import Foundation

@main struct FolderTests {
    static let fm=FileManager.default
    static func patch(_ workspace:Fields)throws->String{
        var meta=workspace
        let notes=meta.removeValue(forKey:"notes") as! [Fields]
        let batch=notes.map{ note -> Fields in
            var head=note
            let body=head.removeValue(forKey:"body") as! Fields
            return ["header":head,"blocks":body["content"]!,"text":head["title"]!]
        }
        return String(decoding:try canonical(["meta":meta,"notes":batch]),as:UTF8.self)
    }
    static func main()throws{
        let temp=fm.temporaryDirectory.appendingPathComponent("Folio-V2-"+UUID().uuidString)
        defer{try? fm.removeItem(at:temp)}
        let local=temp.appendingPathComponent("Local")
        let store=Storage(test:true,directory:local)
        _=try store.load()
        let vault=temp.appendingPathComponent("Portable")
        try fm.createDirectory(at:vault,withIntermediateDirectories:true)
        func file(_ name:String)->URL{vault.appendingPathComponent(name)}
        func bytes(_ name:String)throws->Data{try Data(contentsOf:file(name))}
        func exists(_ name:String)->Bool{fm.fileExists(atPath:file(name).path)}
        let state=local.appendingPathComponent("FolderState.json")
        let folder=Portable(store,defaultFolder:vault)
        let original:Data
        let legacy=file("Folio.json")
        let fromCopy=CommandLine.arguments.count==2
        if fromCopy{
            // Only read the selected legacy folder. All test writes use the new temp root.
            let source=URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
            original=try Data(contentsOf:source.appendingPathComponent("Folio.json"))
            for group in ["Images","Attachments"]{
                let sub=source.appendingPathComponent(group)
                if fm.fileExists(atPath:sub.path){try fm.copyItem(at:sub,to:file(group))}
            }
        }else{
            let attachment=try store.addFile(Data("author".utf8),name:"file.txt")
            let url=try store.resource(attachment)
            try fm.createDirectory(at:file("Attachments"),withIntermediateDirectories:true)
            try fm.copyItem(at:url,to:file("Attachments/"+url.lastPathComponent))
            let fixture=URL(fileURLWithPath:#filePath).deletingLastPathComponent().appendingPathComponent("fixtures/portable-1.13.json")
            let source=try String(contentsOf:fixture,encoding:.utf8)
            let sample=try object(Data(source.replacingOccurrences(of:"LINK",with:attachment).utf8))
            original=try Archive.wrap(["format":1,"workspace":sample,"media":[attachment:digest(Data(contentsOf:url))]])
        }
        try original.write(to:legacy)
        let (raw,_)=try folder.read(vault)
        let space=try object(Data(raw.utf8))
        try store.save(patch(space))
        let baseline=try canonical(space)
        let db=try store.load().raw
        let dbBytes=try canonical(object(Data(db.utf8)))
        precondition(dbBytes==baseline)
        try canonical(["folder":vault.path,"stamp":"stale"]).write(to:state)
        if !fromCopy{
            var conflict=try Archive.check(original)
            var different=space
            different["name"]="另一台 Mac"
            conflict["workspace"]=different
            let foreign=try Archive.wrap(conflict)
            try foreign.write(to:legacy)
            folder.start()
            let preserved=try bytes("Folio.json")
            precondition(!folder.problem.isEmpty && preserved==foreign && !exists("workspace.json"))
            try original.write(to:legacy)
            print("PASS divergent legacy workspace preserved")
        }
        var latest=space
        if !fromCopy {
            latest["last"]="b"
            latest["tabs"]=["b"]
            try store.save(patch(latest))
        }
        folder.start()
        precondition(folder.problem.isEmpty,folder.problem)
        let archive=try fm.contentsOfDirectory(at:local.appendingPathComponent("MigrationBackups"),includingPropertiesForKeys:nil).first!
        let archived=try Data(contentsOf:archive.appendingPathComponent("Folio.json"))
        let restored=temp.appendingPathComponent("Restored")
        try fm.copyItem(at:archive,to:restored)
        let (saved,_)=try folder.read(restored)
        precondition(saved==raw && archived==original && !exists("Folio.json"))
        let (roundtrip,token)=try folder.read(vault)
        let index=try Archive.check(bytes("workspace.json"))
        let meta=index["workspace"] as! Fields
        let count=(space["notes"] as! [Fields]).count
        let migrated=try canonical(latest)
        precondition(Data(roundtrip.utf8)==migrated && meta["notes"]==nil && meta["folders"]==nil && meta["collections"]==nil)
        let again=Portable(store,defaultFolder:vault)
        again.start()
        precondition(again.problem.isEmpty,again.problem)
        print("PASS legacy migration, checked backup, full round trip, restart, \(count) notes")
        if fromCopy{return}

        func push(_ fields:Fields)throws{
            let raw=String(decoding:try canonical(fields),as:UTF8.self)
            try store.save(raw)
            folder.update(patch:raw)
            precondition(folder.problem.isEmpty,folder.problem)
            let (round,_)=try folder.read(vault)
            let localDB=try store.load().raw
            let current=try canonical(object(Data(localDB.utf8)))
            precondition(Data(round.utf8)==current)
        }
        func change(_ id:String,_ title:String,deleted:Bool=false)throws->Fields{
            var header=try Archive.check(bytes((exists("trash/"+id+".json") ? "trash/":"documents/")+id+".json"))
            let body=header.removeValue(forKey:"body") as! Fields
            header["title"]=title
            header["deleted"]=deleted ? 1234567890000:nil
            return ["notes":[["header":header,"blocks":body["content"]!,"text":title]]]
        }
        let unchanged=["workspace.json","folders.json","documents/b.json","trash/old.json","collections/set.json"]
        func fileState()throws->[String]{
            try unchanged.map{ name in
                let attr=try fm.attributesOfItem(atPath:file(name).path)
                return "\(attr[.systemFileNumber]!)-\(attr[.modificationDate]!)-"+digest(try bytes(name))
            }
        }
        let before=try fileState()
        let a=try bytes("documents/a.json")
        try push(change("a","改名"))
        let after=try fileState()
        let updated=try bytes("documents/a.json")
        precondition(before==after && a != updated)
        do{try folder.validateSelection(vault,token);fatalError("changed selection accepted")}catch{}
        print("PASS same-title IDs, one file changed, sibling inodes intact, stale adoption rejected")
        try push(change("a","改名",deleted:true))
        precondition(exists("trash/a.json") && !exists("documents/a.json"))
        try push(change("a","恢复"))
        try push(["notes":[Fields](),"erased":["old"]])
        precondition(exists("documents/a.json") && !exists("trash/a.json") && !exists("trash/old.json"))
        try push(["notes":[["header":["id":"first","title":"新建","modified":5,"folder":""] as Fields,"blocks":[Fields](),"text":"新建"] as Fields]])
        var newMeta=space
        newMeta["notes"]=nil
        newMeta["collections"]=[Fields]()
        newMeta["folders"]=[["id":"f","name":"重命名"]]
        try push(["notes":[Fields](),"meta":newMeta])
        precondition(!exists("collections/set.json"))
        print("PASS trash, restore, purge, addition, order, folder and collection update")

        let additions=try object(Data(#"""
        {
          "dailyTemplate":"daily","reminders":[{"id":"independent","at":"2032-02-29T18:00","title":"复盘"}],
          "collections":[{"id":"projects","name":"项目","view":"table",
            "views":[{"id":"visible","name":"项目视图","view":"gallery","hidden":["ref"]}],
            "columns":[{"id":"ref","type":"relation","choices":[],"name":"相关","target":"projects"}],
            "entries":[{"doc":"a","fields":{"ref":"[\"b\"]"}},{"doc":"b","fields":{}}]}],
          "blocks":[
            {"type":"paragraph","attrs":{"bid":"alarm","remindAt":"2032-02-29T09:00"},"content":[{"type":"inlineMath","attrs":{"latex":"x^2"}}]},
            {"type":"formula","attrs":{"bid":"display","latex":"\\frac{1}{2}"}},
            {"type":"whiteboard","attrs":{"bid":"graph","scene":{"nodes":[{"id":"root","x":-90,"y":7,"kind":"box","text":"版本","color":1}],"links":[]}}},
            {"type":"taskList","attrs":{"bid":"list"},"content":[{"type":"taskItem","attrs":{"bid":"review","plan":{"day":"2032-02-24","repeat":"custom","unit":"week","interval":2,"weekday":2}},"content":[{"type":"paragraph","attrs":{"bid":"title"}}]}]}
          ]
        }
        """#.utf8))
        for k in ["dailyTemplate","reminders","collections"]{newMeta[k]=additions[k]}
        let blocks=additions["blocks"] as! [Fields]
        let entry:Fields=["header":["id":"first","title":"新建","modified":6,"folder":""] as Fields,"blocks":blocks,"text":"版本"]
        try push(["notes":[entry],"meta":newMeta])
        let record=try Archive.check(bytes("documents/first.json"))
        let content=(record["body"] as! Fields)["content"] as! [Fields]
        let written=try canonical(["blocks":content])
        let expectedBlocks=try canonical(["blocks":blocks])
        precondition(written==expectedBlocks && exists("collections/projects.json"))
        print("PASS portable formulas, scene, block and standalone reminders, repeat pattern, views and relations")

        let probe=FolderProbe()
        let base=try object(Data(contentsOf:store.root.appendingPathComponent("FolderState.json")))["files"] as! [String:String]
        let same=try probe.scan(folder.dir,base:base)
        precondition(same.isEmpty)
        let changeA=try change("a","本机未同步")
        let originalA=try bytes("documents/a.json")
        let rawPatch=String(decoding:try canonical(changeA),as:UTF8.self)
        try store.save(rawPatch)
        try Data("partial".utf8).write(to:file("documents/a.json"))
        do{_=try probe.scan(folder.dir,base:base);fatalError("accepted incomplete sync")}catch{}
        try a.write(to:file("documents/a.json"))
        let changed=try probe.scan(folder.dir,base:base)
        precondition(changed["updated"] as? Int==1)
        print("PASS read-only discovery, partial sync and external note edits")
        folder.update(patch:rawPatch)
        let other=try bytes("documents/a.json")
        precondition(!folder.problem.isEmpty && other==a)
        let preview=try folder.compareFolder()
        let changes=preview["changes"] as! [Fields]
        precondition(changes.contains{$0["id"] as? String=="a" && $0["local"] as? Bool==true && $0["remote"] as? Bool==true})
        let confirmed=try bytes("documents/a.json")
        precondition(confirmed==a)
        try originalA.write(to:file("documents/a.json"))
        do{
            _=try folder.mergeFolder(token:preview["token"] as! String,patch:rawPatch)
            fatalError("concurrent external modification accepted")
        }catch{}
        try a.write(to:file("documents/a.json"))
        let retry=try folder.compareFolder()
        try store.save(String(decoding:canonical(try change("a","又一次修改")),as:UTF8.self))
        do{
            _=try folder.mergeFolder(token:retry["token"] as! String,patch:rawPatch)
            fatalError("concurrent local modification accepted")
        }catch{}
        try store.save(rawPatch)
        let current=try folder.compareFolder()
        let merged=try folder.mergeFolder(token:current["token"] as! String,patch:rawPatch)
        precondition(merged["ready"] as? Bool==true)
        let backups=try fm.contentsOfDirectory(at:folder.recoveryDir,includingPropertiesForKeys:nil)
        precondition(backups.count==1)
        for name in ["本机","文件夹"]{
            let backup=try Archive.check(Data(contentsOf:backups[0].appendingPathComponent(name+".json")))
            _=try Archive.validate(backup)
            let w=try object(Data((backup["workspace"] as! String).utf8))
            let n=(w["notes"] as! [Fields]).first{$0["id"] as? String=="a"}!
            precondition((n["title"] as? String=="本机未同步")==(name=="本机"))
        }
        print("PASS compare without writing, stale previews on both sides rejected, two verified recovery archives")
        folder.update()
        let localA=try Archive.check(bytes("documents/a.json"))
        precondition(folder.problem.isEmpty && localA["title"] as? String=="本机未同步")
        try Data("{}".utf8).write(to:file("documents/a.json"))
        do{_=try folder.read(vault);fatalError("broken JSON accepted")}catch{}
        try fm.removeItem(at:file("documents/a.json"))
        do{_=try folder.read(vault);fatalError("missing file accepted")}catch{}
        try fm.createSymbolicLink(at:file("documents/a.json"),withDestinationURL:file("documents/b.json"))
        do{_=try folder.read(vault);fatalError("symlink accepted")}catch{}
        try fm.removeItem(at:file("documents/a.json"))
        try Archive.wrap(localA).write(to:file("documents/a.json"))
        print("PASS conflicting file protected, retry from SQLite, missing, corrupt and symlink rejected")

        // Simulate an interruption between creating a trash file and switching the index.
        var journal=try object(Data(contentsOf:state))
        var pending=journal["files"] as! [String:String]
        var partial=localA
        partial["deleted"]=42
        let moved=try Archive.wrap(partial)
        pending["trash/a.json"]=digest(moved)
        pending["documents/a.json"]=nil
        journal["pending"]=pending
        try canonical(journal).write(to:state)
        try moved.write(to:file("trash/a.json"))
        let recovered=Portable(store)
        recovered.start()
        precondition(recovered.problem.isEmpty && exists("documents/a.json") && !exists("trash/a.json"),recovered.problem)
        let copy=temp.appendingPathComponent("New")
        guard case .current=try recovered.selectDirectory(vault) else{fatalError("same folder should keep history")}
        let foreign=temp.appendingPathComponent("Unrelated")
        try fm.createDirectory(at:foreign,withIntermediateDirectories:true)
        let unrelated=foreign.appendingPathComponent("personal.txt")
        try original.write(to:unrelated)
        do{_=try recovered.selectDirectory(foreign);fatalError("unrelated folder accepted")}catch{}
        let intact=try Data(contentsOf:unrelated)
        precondition(intact==original && recovered.dir.path==vault.path)
        try fm.createDirectory(at:copy,withIntermediateDirectories:true)
        guard case .created=try recovered.selectDirectory(copy) else{fatalError("empty folder not initialized")}
        let (expected,_)=try recovered.read(copy)
        guard case .existing(let prior,let stamp)=try recovered.selectDirectory(vault) else{fatalError("existing notes not detected")}
        precondition(recovered.dir.path==copy.path)
        print("PASS single picker, current folder protected, unrelated files intact, empty setup, read-only preview")
        try recovered.validateSelection(vault,stamp)
        try store.save(patch(object(Data(prior.utf8))),replacing:true)
        recovered.adopt(vault,stamp)
        precondition(prior==expected && recovered.problem.isEmpty && recovered.dir.path==vault.path)
        print("PASS interrupted batch recovery, choose empty, validate and adopt")
    }
}
