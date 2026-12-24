import Foundation

// The synced index holds ordering and settings, never the bodies or hashes of notes.
// The latter would turn every keystroke into a write to a shared file.
private typealias Fingerprints = [String:String]
private let externalEdit = StorageError("文件夹有外部更改，本机编辑已保留。请在设置中比较版本后再继续写入。")
private let invalidFolder = StorageError("笔记文件夹不完整或校验失败，请等待同步完成后重试。")
private let groups = ["documents","trash","collections"]

private func validID(_ id:String) throws {
    guard !id.isEmpty, id.utf8.count <= 240,
          id.range(of:"[^a-zA-Z0-9_-]",options:.regularExpression)==nil else {
        throw StorageError("文档或合集的文件名无效。")
    }
}
private func uniqueIDs(_ ids:[String]) throws {
    var seen=Set<String>()
    for id in ids {
        try validID(id)
        guard seen.insert(id.lowercased()).inserted else{throw StorageError("文件名重复，已暂停写入。")}
    }
}
private func identifier(_ record:Fields)throws->String {
    guard let id=record["id"] as? String,record["checksum"]==nil else{throw invalidFolder}
    try validID(id)
    return id
}
private func inTrash(_ note:Fields)->Bool{(note["deleted"] as? NSNumber)?.boolValue == true}
private func notePath(_ id:String,_ deleted:Bool)->String{(deleted ? "trash/":"documents/")+id+".json"}

// All paths supplied here have constant components or validated IDs. Reject symlinks
// even if they currently point to another file inside this same workspace.
private func path(_ name:String,in root:URL)throws->URL{
    var url=root
    for component in name.split(separator:"/"){
        guard component != ".",component != ".." else{throw invalidFolder}
        url.appendPathComponent(String(component))
        if (try? FileManager.default.destinationOfSymbolicLink(atPath:url.path)) != nil {
            throw StorageError("笔记文件夹中有符号链接，已暂停读写。")
        }
    }
    return url
}
private func mediaPath(_ link:String,in root:URL)throws->URL{
    guard Archive.refs(link)==Set([link]),let name=URL(string:link)?.lastPathComponent,
          link.hasSuffix("/"+name) else{throw StorageError("附件名称无效。")}
    return try path((link.hasPrefix("folio-image:") ? "Images/":"Attachments/")+name,in:root)
}
private func fingerprint(_ url:URL)throws->String?{
    guard FileManager.default.fileExists(atPath:url.path) else{return nil}
    return digest(try Data(contentsOf:url,options:.mappedIfSafe))
}
private func jsonPaths(_ root:URL)throws->Set<String>{
    let fm=FileManager.default
    var paths=Set<String>()
    for name in ["workspace.json","folders.json"] {
        if fm.fileExists(atPath:try path(name,in:root).path){paths.insert(name)}
    }
    for group in groups{
        let sub=try path(group,in:root)
        if !fm.fileExists(atPath:sub.path){continue}
        for item in try fm.contentsOfDirectory(at:sub,includingPropertiesForKeys:nil,options:.skipsHiddenFiles)
            where item.pathExtension.lowercased()=="json" {
            try validID(item.deletingPathExtension().lastPathComponent)
            paths.insert(group+"/"+item.lastPathComponent)
        }
    }
    return paths
}

private struct Catalog {
    var meta=Fields()
    var order=[String]()
    var trash=Set<String>()
    var collections:[String]?
    var media=Fingerprints()
    var links=[String:Set<String>]()

    func manifest()throws->Data{
        var fields:Fields=["format":2,"workspace":meta,"order":order,"trash":trash.sorted(),"media":media]
        if let collections=collections{fields["collections"]=collections}
        return try Archive.wrap(fields)
    }
    // Accept a full SQLite snapshot on startup, or the exact patch committed by Library.write.
    mutating func parts(_ change:Fields,full:Bool,store:Storage,dir:URL)throws->[String:Data]{
        var parts=[String:Data]()
        var indexChanged=full,mediaChanged=full
        func include(_ name:String,_ record:Fields)throws{
            let found=Archive.referenced(record)
            if found != (links[name] ?? []){mediaChanged=true}
            links[name]=found
            parts[name]=try Archive.wrap(record)
        }
        if var settings=full ? change:change["meta"] as? Fields {
            settings.removeValue(forKey:"notes")
            guard let folders=settings.removeValue(forKey:"folders") as? [Fields] else{throw invalidFolder}
            try include("folders.json",["folders":folders])
            let sets=settings.removeValue(forKey:"collections") as? [Fields]
            let ids=try sets?.map(identifier)
            try uniqueIDs(ids ?? [])
            for removed in Set(collections ?? []).subtracting(ids ?? []) {
                links["collections/"+removed+".json"]=nil
                mediaChanged=true
            }
            collections=ids
            for item in sets ?? []{try include("collections/"+identifier(item)+".json",item)}
            meta=settings
            links["workspace.json"]=Archive.referenced(meta)
            indexChanged=true
            mediaChanged=true
        }
        let erased=Set(change["erased"] as? [String] ?? [])
        if !erased.isEmpty{
            for id in erased{
                try validID(id)
                links[notePath(id,trash.contains(id))]=nil
                trash.remove(id)
            }
            order.removeAll{erased.contains($0)}
            indexChanged=true
            mediaChanged=true
        }
        guard let notes=change["notes"] as? [Fields] else{throw invalidFolder}
        var inserted=[String]()
        for entry in notes {
            var note=entry
            if !full {
                guard let header=entry["header"] as? Fields,let blocks=entry["blocks"] as? [Fields] else{throw invalidFolder}
                note=header
                note["body"]=["type":"doc","content":blocks] as Fields
            }
            let id=try identifier(note)
            let old=trash.contains(id),deleted=inTrash(note)
            if links[notePath(id,old)]==nil {inserted.append(id)}
            if old != deleted {
                links[notePath(id,old)]=nil
                if deleted{trash.insert(id)}else{trash.remove(id)}
                indexChanged=true
                mediaChanged=true
            }
            try include(notePath(id,deleted),note)
        }
        if !inserted.isEmpty{
            order=inserted+order
            try uniqueIDs(order)
            indexChanged=true
        }
        if mediaChanged{
            let required=links.values.reduce(into:Set<String>()){$0.formUnion($1)}
            var next=Fingerprints()
            for link in required{
                let url=try mediaPath(link,in:dir)
                if !full,let known=media[link],FileManager.default.fileExists(atPath:url.path){
                    next[link]=known
                    continue
                }
                let bytes=try Data(contentsOf:store.resource(link),options:.mappedIfSafe)
                let hash=digest(bytes)
                if let existing=try fingerprint(url) {
                    guard hash==existing else{throw StorageError("笔记文件夹中存在同名但内容不同的附件。")}
                }else{
                    try FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)
                    try bytes.write(to:url,options:.withoutOverwriting)
                }
                next[link]=hash
            }
            if media != next{indexChanged=true}
            media=next
        }
        if indexChanged{parts["workspace.json"]=try manifest()}
        return parts
    }
}

// A folder can be opened on another Mac with just the synced directory.
// Verify the individual checksums, referenced media and all IDs before adoption.
private struct FolderSnapshot {
    var workspace:Fields
    var hashes=Fingerprints()
    var legacy:String?
    var media:Fingerprints
    var stamp:String {
        get throws {
            if let legacy=legacy{return legacy}
            return digest(try canonical(hashes))
        }
    }

    static func load(_ root:URL,importInto store:Storage?=nil,legacyOnly:Bool=false,expected:String?=nil)throws->FolderSnapshot{
        var hashes=Fingerprints()
        func read(_ name:String)throws->Fields{
            let data=try Data(contentsOf:path(name,in:root))
            guard try object(data)["checksum"] is String else{throw invalidFolder}
            hashes[name]=digest(data)
            return try Archive.check(data)
        }
        let old=try path("Folio.json",in:root)
        let current=try path("workspace.json",in:root)
        let result:FolderSnapshot
        if legacyOnly || !FileManager.default.fileExists(atPath:current.path){
            let data=try Data(contentsOf:old)
            let record=try Archive.check(data)
            guard record["format"] as? Int==1,let workspace=record["workspace"] as? Fields,
                  let media=record["media"] as? Fingerprints else{throw invalidFolder}
            result=FolderSnapshot(workspace:workspace,legacy:digest(data),media:media)
        }else{
            let index=try read("workspace.json")
            guard index["format"] as? Int==2,var meta=index["workspace"] as? Fields,
                  meta["notes"]==nil,meta["folders"]==nil,meta["collections"]==nil,
                  let order=index["order"] as? [String],let deleted=index["trash"] as? [String],
                  let media=index["media"] as? Fingerprints,
                  let folders=try read("folders.json")["folders"] as? [Fields] else{throw invalidFolder}
            try uniqueIDs(order)
            let trash=Set(deleted)
            guard trash.count==deleted.count,trash.isSubset(of:order) else{throw invalidFolder}
            meta["folders"]=folders
            meta["notes"]=try order.map{ id -> Fields in
                let note=try read(notePath(id,trash.contains(id)))
                guard try identifier(note)==id,inTrash(note)==trash.contains(id) else{throw invalidFolder}
                return note
            }
            if let value=index["collections"]{
                guard let ids=value as? [String] else{throw invalidFolder}
                try uniqueIDs(ids)
                meta["collections"]=try ids.map{ id -> Fields in
                    let item=try read("collections/"+id+".json")
                    guard try identifier(item)==id else{throw invalidFolder}
                    return item
                }
            }
            guard try jsonPaths(root)==Set(hashes.keys) else{throw externalEdit}
            result=FolderSnapshot(workspace:meta,hashes:hashes,media:media)
        }
        guard result.workspace["version"] as? Int==1,result.workspace["notes"] is [Fields],
              result.workspace["folders"] is [Fields],Archive.referenced(result.workspace)==Set(result.media.keys)
            else{throw invalidFolder}
        if let expected=expected,try result.stamp != expected{throw externalEdit}
        for (link,hash) in result.media{
            let src=try mediaPath(link,in:root)
            let data=try Data(contentsOf:src,options:.mappedIfSafe)
            guard digest(data)==hash else{throw StorageError("图片或附件校验失败，请等待同步完成。")}
            if let store=store{
                let dest=try mediaPath(link,in:store.root)
                if let existing=try fingerprint(dest){
                    guard existing==hash else{throw StorageError("本机已有同名但内容不同的附件。")}
                }else{try data.write(to:dest,options:.withoutOverwriting)}
                _=try store.resource(link)
            }
        }
        return result
    }
}

// Lives on a utility queue. The cache only avoids unchanged reads for discovery.
// Applying still re-reads and checks both snapshots, independent of this cache.
final class FolderProbe {
    private struct Entry {
        let modified:Date, created:Date, size:Int, inode:UInt64, hash:String
    }
    private var cache=[String:Entry]()
    private var previous:URL?
    private var watches=[String:DispatchSourceFileSystemObject]()
    private let queue=DispatchQueue(label:"folio.folder.scan",qos:.utility)
    private var notified:Fingerprints?
    private var summary=Fields()
    private func watch(_ root:URL,changed:@escaping ()->Void) throws {
        for name in [""]+groups+["Images","Attachments"] where watches[name]==nil {
            let url=try path(name,in:root)
            let fd=open(url.path,O_EVTONLY|O_NOFOLLOW|O_DIRECTORY)
            if fd<0{continue}
            let source=DispatchSource.makeFileSystemObjectSource(fileDescriptor:fd,eventMask:[.write,.delete,.rename,.revoke],queue:queue)
            source.setCancelHandler{close(fd)}
            source.setEventHandler{ [weak self] in
                guard let self=self,let current=self.watches[name] else{return}
                if !current.data.intersection([.delete,.rename,.revoke]).isEmpty{
                    current.cancel();self.watches[name]=nil
                }
                DispatchQueue.main.async{changed()}
            }
            watches[name]=source;source.resume()
        }
    }
    deinit{for source in watches.values{source.cancel()}}
    func schedule(_ root:URL,state:URL,changed:@escaping ()->Void,reply:@escaping (Fields)->Void){
        queue.async {
            let result:Fields
            do{
                if self.previous != root{
                    self.watches.values.forEach{$0.cancel()}
                    self.watches.removeAll()
                }
                try self.watch(root,changed:changed)
                let saved=try object(Data(contentsOf:state))
                guard saved["folder"] as? String==root.path,saved["pending"]==nil,
                    let base=saved["files"] as? Fingerprints else{throw invalidFolder}
                result=try self.scan(root,base:base)
            }catch{DispatchQueue.main.async{reply(["waiting":true])};return}
            DispatchQueue.main.async{reply(result)}
        }
    }
    func scan(_ root:URL,base:[String:String])throws->Fields{
        if previous != root{previous=root;cache.removeAll();notified=nil}
        guard (try? FileManager.default.destinationOfSymbolicLink(atPath:root.path))==nil else{throw invalidFolder}
        let names=try jsonPaths(root)
        guard names.contains("workspace.json"),names.contains("folders.json") else{throw invalidFolder}
        var next=[String:Entry]()
        for name in names {
            let url=try path(name,in:root)
            let attr=try FileManager.default.attributesOfItem(atPath:url.path)
            guard let date=attr[.modificationDate] as? Date,let created=attr[.creationDate] as? Date,
                let size=attr[.size] as? NSNumber,let file=attr[.systemFileNumber] as? NSNumber else{throw invalidFolder}
            if let old=cache[name],old.modified==date,old.created==created,old.size==size.intValue,old.inode==file.uint64Value {
                next[name]=old
            }else{
                guard let hash=try fingerprint(url) else{throw invalidFolder}
                next[name]=Entry(modified:date,created:created,size:size.intValue,inode:file.uint64Value,hash:hash)
            }
        }
        cache=next
        let disk=next.mapValues{$0.hash}
        if disk==base{notified=nil;return [:]}
        if disk==notified{return summary}
        // Reject an incomplete sync, including a missing image or a partial deletion.
        let incoming=try FolderSnapshot.load(root)
        guard incoming.hashes==disk else{throw invalidFolder}
        var added=0,updated=0,removed=0
        let docs=Set(base.keys).union(names).filter{$0.hasPrefix("documents/")}
        for name in docs where base[name] != disk[name]{
            if base[name]==nil{added+=1}
            else if disk[name]==nil{removed+=1}
            else{updated+=1}
        }
        summary=["changed":true,"added":added,"updated":updated,"removed":removed,"stamp":try incoming.stamp]
        notified=disk
        return summary
    }
}

final class Portable {
    private let probe=FolderProbe()
    func scanChanges(changed:@escaping ()->Void,reply:@escaping (Fields)->Void){
        let original=dir
        probe.schedule(dir,state:stateURL,changed:changed){[weak self] result in
            reply(self?.dir==original ? result : [:])
        }
    }
    let store:Storage
    private let fm=FileManager.default
    private(set) var dir:URL
    private(set) var problem=""
    private var loaded=false
    private var catalog=Catalog()
    private var hashes=Fingerprints()
    private var legacy:String?
    private var selection:FolderSnapshot?
    private var stateURL:URL{store.root.appendingPathComponent("FolderState.json")}
    var manifest:URL{dir.appendingPathComponent("workspace.json")}
    var status:Fields {
        ["folder":dir.path,"displayPath":(dir.path as NSString).abbreviatingWithTildeInPath,"problem":problem,"ready":loaded && problem.isEmpty,"recovery":fm.fileExists(atPath:recoveryDir.path),
         "count":catalog.media.count,"documents":catalog.order.count,"trashed":catalog.trash.count]
    }
    init(_ storage:Storage,defaultFolder:URL?=nil){
        store=storage
        dir=defaultFolder ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("折页资料库",isDirectory:true)
    }
    private func checkRoot(_ folder:URL)throws{
        let root=folder.resolvingSymlinksInPath().standardizedFileURL.path
        let local=store.root.resolvingSymlinksInPath().standardizedFileURL.path
        guard root != local,!root.hasPrefix(local+"/"),!local.hasPrefix(root+"/"),root != "/" else{
            throw StorageError("请选择本机数据库之外的文件夹。")
        }
    }
    private func ensureEmpty(_ folder:URL)throws{
        try checkRoot(folder)
        if fm.fileExists(atPath:folder.path){
            let items=try fm.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil,options:.skipsHiddenFiles)
            guard items.isEmpty else{throw StorageError("请选择空文件夹或已有的折页笔记文件夹。原有文件未改动。")}
        }else{try fm.createDirectory(at:folder,withIntermediateDirectories:true)}
    }
    private func remember(pending:Fingerprints?=nil)throws{
        var state:Fields=["folder":dir.path,"format":2,"files":hashes]
        if let pending=pending{state["pending"]=pending}
        if let legacy=legacy{state["legacy"]=legacy}
        try canonical(state).write(to:stateURL,options:.atomic)
    }
    private func snapshot()throws->Fields{
        guard let raw=try store.library.read(adopt:false) else{throw StorageError("尚未载入笔记。")}
        return try object(Data(raw.utf8))
    }
    // If a save was interrupted, each managed file must match either side of that
    // exact write. Never accept an unrelated external edit during recovery.
    private func reconcile(_ previous:Fingerprints,_ pending:Fingerprints?)throws{
        let next=pending ?? previous
        let allowed=Set(previous.keys).union(next.keys)
        let present=try jsonPaths(dir)
        guard present.isSubset(of:allowed) else{throw externalEdit}
        var disk=Fingerprints()
        for name in allowed{
            let value=present.contains(name) ? try fingerprint(path(name,in:dir)):nil
            guard value==previous[name] || value==next[name] else{throw externalEdit}
            disk[name]=value
        }
        hashes=disk
    }

    func start(){
        guard !loaded else{return}
        do{
            let space=try snapshot()
            hashes=[:]
            legacy=nil
            if fm.fileExists(atPath:stateURL.path){
                let state=try object(Data(contentsOf:stateURL))
                guard let folder=state["folder"] as? String else{throw invalidFolder}
                dir=URL(fileURLWithPath:folder,isDirectory:true)
                try checkRoot(dir)
                guard fm.fileExists(atPath:dir.path) else{throw StorageError("笔记文件夹暂不可用，修改仍保存在本机。")}
                if let previous=state["files"] as? Fingerprints,state["format"] as? Int==2{
                    try reconcile(previous,state["pending"] as? Fingerprints)
                    legacy=state["legacy"] as? String
                }else if let saved=state["stamp"] as? String{
                    let old=try FolderSnapshot.load(dir,legacyOnly:true)
                    if old.legacy != saved {
                        // v1 may have committed a tab switch locally after the last folder export.
                        // Allow only navigation state to differ. The original stays in the backup.
                        func content(_ value:Fields)throws->Data {
                            var copy=value
                            for key in ["last","tabs","split"]{copy.removeValue(forKey:key)}
                            return try canonical(copy)
                        }
                        guard try content(space)==content(old.workspace) else{throw externalEdit}
                    }
                    guard try jsonPaths(dir).isEmpty else{throw externalEdit}
                    legacy=old.legacy
                }else{throw invalidFolder}
            }else{try ensureEmpty(dir)}
            try write(space,full:true)
        }catch{problem=error.localizedDescription}
    }

    // Keep an independent, byte-for-byte copy, including media, outside the sync tree.
    private func backupLegacy(_ hash:String)throws->URL{
        let component=hash.replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"+",with:"-")
        guard component.range(of:"^[A-Za-z0-9_-]{43}=$",options:.regularExpression) != nil else{throw invalidFolder}
        let backup=store.root.appendingPathComponent("MigrationBackups").appendingPathComponent(component)
        let source=try path("Folio.json",in:dir)
        let target=backup.appendingPathComponent("Folio.json")
        if let current=try fingerprint(source){
            guard current==hash else{throw externalEdit}
            try fm.createDirectory(at:backup,withIntermediateDirectories:true)
            if !fm.fileExists(atPath:target.path){try fm.copyItem(at:source,to:target)}
        }
        guard try fingerprint(target)==hash else{throw invalidFolder}
        let old=try Archive.check(Data(contentsOf:target))
        guard let media=old["media"] as? Fingerprints else{throw invalidFolder}
        for (link,value) in media{
            let saved=try mediaPath(link,in:backup)
            if !fm.fileExists(atPath:saved.path){
                try fm.createDirectory(at:saved.deletingLastPathComponent(),withIntermediateDirectories:true)
                try fm.copyItem(at:mediaPath(link,in:dir),to:saved)
            }
            guard try fingerprint(saved)==value else{throw invalidFolder}
        }
        return target
    }
    private func write(_ change:Fields,full:Bool)throws{
        guard fm.fileExists(atPath:dir.path) else{throw StorageError("笔记文件夹不可用，修改仍保存在本机。")}
        let old=try path("Folio.json",in:dir)
        let backup=try legacy.map(backupLegacy)
        if backup==nil && fm.fileExists(atPath:old.path){throw externalEdit}
        if full{
            try reconcile(hashes,nil)
            for group in groups{
                try fm.createDirectory(at:path(group,in:dir),withIntermediateDirectories:true)
            }
        }else if try fingerprint(path("workspace.json",in:dir)) != hashes["workspace.json"]{throw externalEdit}

        var next=full ? Catalog():catalog
        let parts=try next.parts(change,full:full,store:store,dir:dir)
        let removed=Set(hashes.keys).subtracting(next.links.keys)
        var target=hashes
        var changed=[String]()
        for (name,data) in parts{
            let value=digest(data)
            if hashes[name] != value{changed.append(name)}
            target[name]=value
        }
        for name in removed{target[name]=nil}
        let touched=Set(parts.keys).union(removed)
        func checked(_ name:String)throws->URL{
            let url=try path(name,in:dir)
            guard try fingerprint(url)==hashes[name] else{throw externalEdit}
            return url
        }
        for name in touched{_ = try checked(name)}
        if target != hashes || legacy != nil {
            try remember(pending:target)
            // Install new copies before changing the index or retiring the previous files.
            for name in changed.filter({$0 != "workspace.json"})+changed.filter({$0=="workspace.json"}){
                guard let data=parts[name] else{throw invalidFolder}
                let url=try checked(name)
                try data.write(to:url,options:.atomic)
                guard try fingerprint(url)==target[name] else{throw externalEdit}
            }
            for name in removed{try fm.removeItem(at:checked(name))}
        }
        if full {
            let verified=try FolderSnapshot.load(dir)
            guard verified.hashes==target,try canonical(verified.workspace)==canonical(change) else{throw invalidFolder}
            if let legacy=legacy,let original=try fingerprint(old){
                guard original==legacy,let backup=backup,try fingerprint(backup)==legacy else{throw externalEdit}
                try fm.removeItem(at:old)
            }
            legacy=nil
        }
        let saveState=full || target != hashes
        hashes=target
        if saveState{try remember()}
        catalog=next
        loaded=true
        problem=""
    }
    func update(patch:String?=nil){
        if !loaded{
            if patch==nil{start()}
            return
        }
        do{
            if let patch=patch{try write(object(Data(patch.utf8)),full:false)}
            else{try write(snapshot(),full:true)}
        }catch{loaded=false;problem=error.localizedDescription}
    }
    enum Choice {
        case current, created
        case existing(String,String)
    }
    // A single picker handles new locations and other workspaces. Previewing a
    // workspace never imports files or discards the open workspace's history.
    func selectDirectory(_ folder:URL)throws->Choice{
        try checkRoot(folder)
        let url=folder.resolvingSymlinksInPath().standardizedFileURL
        let current=dir.resolvingSymlinksInPath().standardizedFileURL
        let same=url.path==current.path
        let managed=groups+["Images","Attachments"]
        if managed.contains(where:{(url.path+"/").lowercased().hasPrefix((current.path+"/"+$0+"/").lowercased())}){
            throw StorageError("这里存放着折页的文档或附件，请另选文件夹。")
        }
        let exists=try ["workspace.json","Folio.json"].contains{ name in
            fm.fileExists(atPath:try path(name,in:folder).path)
        }
        guard exists else{
            try choose(folder)
            return .created
        }
        let preview=try FolderSnapshot.load(folder)
        if same,preview.legacy==nil,preview.hashes==hashes,loaded,problem.isEmpty{return .current}
        return try .existing(String(decoding:canonical(preview.workspace),as:UTF8.self),preview.stamp)
    }
    func choose(_ folder:URL)throws{
        try ensureEmpty(folder)
        let previous=(dir,hashes,catalog,legacy,loaded,problem)
        let state=fm.fileExists(atPath:stateURL.path) ? try Data(contentsOf:stateURL):nil
        dir=folder
        hashes=[:]
        legacy=nil
        do{try write(snapshot(),full:true)}
        catch{
            (dir,hashes,catalog,legacy,loaded,problem)=previous
            if let state=state{try state.write(to:stateURL,options:.atomic)}
            else if fm.fileExists(atPath:stateURL.path){try fm.removeItem(at:stateURL)}
            throw error
        }
    }
    private var preview:(folder:String,local:String,remote:String,token:String)?
    var recoveryDir:URL{store.root.appendingPathComponent("ConflictBackups",isDirectory:true)}

    // Read both snapshots without adopting either. The last acknowledged hashes
    // are the common ancestor, including when start() refused a changed folder.
    func compareFolder()throws->Fields {
        preview=nil
        try checkRoot(dir)
        let state=try object(Data(contentsOf:stateURL))
        guard state["folder"] as? String==dir.path,
              let base=state["files"] as? Fingerprints else{throw invalidFolder}
        let remote=try FolderSnapshot.load(dir)
        guard remote.legacy==nil else{throw invalidFolder}
        let local=try snapshot()
        func signatures(_ space:Fields)throws->Fingerprints{
            var result=Fingerprints()
            for note in space["notes"] as? [Fields] ?? [] {
                result[try identifier(note)]=digest(try Archive.wrap(note))
            }
            return result
        }
        let a=try signatures(local),b=try signatures(remote.workspace)
        var changes=[Fields]()
        for id in Set(a.keys).union(b.keys).sorted() where a[id] != b[id] {
            let old=base[notePath(id,false)] ?? base[notePath(id,true)]
            changes.append(["id":id,"local":a[id] != old,"remote":b[id] != old])
        }
        let token=UUID().uuidString
        preview=(dir.path,digest(try canonical(local)),try remote.stamp,token)
        return ["token":token,"changes":changes,"remote":String(decoding:try canonical(remote.workspace),as:UTF8.self)]
    }

    func mergeFolder(token:String,patch:String)throws->Fields{
        let local=try snapshot()
        guard let request=preview,request.folder==dir.path,request.token==token,
              try digest(canonical(local))==request.local else{throw StorageError("本机资料已变化，请重新比较。")}
        preview=nil
        try validateSelection(dir,request.remote)
        guard let remote=selection else{throw invalidFolder}
        defer{selection=nil}
        // Both recovery files use the existing backup importer and include media.
        let base=recoveryDir
        try fm.createDirectory(at:base,withIntermediateDirectories:true)
        let backup=base.appendingPathComponent("Merge-"+String(Int(Date().timeIntervalSince1970*1000))+"-"+token,isDirectory:true)
        try fm.createDirectory(at:backup,withIntermediateDirectories:false)
        for (name,space) in [("本机",local),("文件夹",remote.workspace)] {
            let json=String(decoding:try canonical(space),as:UTF8.self)
            try store.export(json,to:backup.appendingPathComponent(name+".json"),backup:true)
        }
        try validateSelection(dir,request.remote)
        try store.save(patch)
        adopt(dir,request.remote)
        // Do not let recovery snapshots grow without bound.
        let owned=((try? fm.contentsOfDirectory(atPath:base.path)) ?? []).filter{
            $0.range(of:"^Merge-[0-9]+-[A-F0-9-]{36}$",options:.regularExpression) != nil
        }.sorted()
        for old in owned.dropLast(5) {
            let url=base.appendingPathComponent(old)
            guard (try? fm.destinationOfSymbolicLink(atPath:url.path))==nil,
                  let contents=try? fm.contentsOfDirectory(atPath:url.path),
                  Set(contents)==Set(["本机.json","文件夹.json"]) else{continue}
            try? fm.removeItem(at:url)
        }
        return status
    }
    func read(_ folder:URL)throws->(String,String){
        try checkRoot(folder)
        let result=try FolderSnapshot.load(folder,importInto:store)
        return try (String(decoding:canonical(result.workspace),as:UTF8.self),result.stamp)
    }
    func validateSelection(_ folder:URL,_ original:String)throws{
        selection=nil
        try checkRoot(folder)
        let result=try FolderSnapshot.load(folder,importInto:store,expected:original)
        if result.legacy==nil{
            guard !fm.fileExists(atPath:try path("Folio.json",in:folder).path) else{throw externalEdit}
        }else{
            guard try jsonPaths(folder).isEmpty else{throw externalEdit}
        }
        selection=result
    }
    func adopt(_ folder:URL,_ original:String){
        // SQLite has already committed this replacement. A failed folder write must
        // report local-only status instead of leaving the editor on the old space.
        loaded=false
        defer{selection=nil}
        do{
            guard let result=selection,try result.stamp==original else{throw externalEdit}
            dir=folder
            hashes=result.hashes
            legacy=result.legacy
            try remember()
            try write(snapshot(),full:true)
        }catch{problem=error.localizedDescription}
    }
}
