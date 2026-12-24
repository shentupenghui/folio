import AppKit

// Stage a complete export beside the destination. Never merge into existing output.
final class ExportSession {
    let temp:URL
    let output:URL
    let files=FileManager.default
    init(_ base:URL,_ title:String)throws{
        let safe=title.replacingOccurrences(of:"/",with:"-").replacingOccurrences(of:":",with:"-")
        output=base.appendingPathComponent("折页 - "+String(safe.prefix(48))+" - "+String(UUID().uuidString.prefix(6)),isDirectory:true)
        temp=base.appendingPathComponent(".folio-export-"+UUID().uuidString,isDirectory:true)
        try files.createDirectory(at:temp,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
    }
    deinit { try? files.removeItem(at:temp) }
    func path(_ key:String,directory:Bool=false)throws->URL{
        let attr=try files.attributesOfItem(atPath:temp.path)
        guard attr[.type] as? FileAttributeType == .typeDirectory else{throw StorageError("临时目录不可用")}
        let parts=key.components(separatedBy:"/")
        guard !parts.isEmpty,parts.count<128 else{throw StorageError("导出路径过深")}
        var url=temp
        for (index,name) in parts.enumerated(){
            guard !name.isEmpty,!name.hasPrefix("."),!name.contains(":"),!name.contains("\0"),name.utf8.count<=255 else{throw StorageError("导出文件名无效")}
            let dir=directory || index+1<parts.count
            url=url.appendingPathComponent(name,isDirectory:dir)
            if let attr=try? files.attributesOfItem(atPath:url.path){
                guard dir,attr[.type] as? FileAttributeType == .typeDirectory else{throw StorageError("导出路径冲突")}
            }else if dir{try files.createDirectory(at:url,withIntermediateDirectories:false)}
        }
        return url
    }
    func write(_ data:Data,_ key:String)throws{
        try data.write(to:path(key),options:.withoutOverwriting)
    }
}
extension FolioApp {
    func exportBatch(_ action:String,_ raw:String,_ args:Fields,_ reply:@escaping Response)throws{
        if action=="beginBatch"{
            guard batch==nil else{throw StorageError("已有导出任务")}
            func start(_ parent:URL){
                do{
                    let folder=parent.resolvingSymlinksInPath().standardizedFileURL
                    if !testing {
                        for root in [self.store.root,self.portable.manifest.deletingLastPathComponent()]{
                            let path=root.resolvingSymlinksInPath().standardizedFileURL.path
                            guard folder.path != path,!folder.path.hasPrefix(path+"/") else{throw StorageError("请选择资料库以外的文件夹")}
                        }
                    }
                    self.batch=try ExportSession(folder,raw)
                    reply(true,nil)
                }catch{reply(nil,error.localizedDescription)}
            }
            if testing {start(store.root);return}
            let panel=NSOpenPanel()
            panel.canChooseFiles=false;panel.canChooseDirectories=true;panel.canCreateDirectories=true;panel.prompt="导出到这里"
            panel.beginSheetModal(for:window){result in
                if result == .OK,let url=panel.url {start(url)} else {reply(false,nil)}
            }
            return
        }
        guard let batch else{throw StorageError("导出会话已结束")}
        switch action{
        case "batchFolder": _ = try batch.path(raw,directory:true)
        case "batchPage":
            let path=args["path"] as? String ?? ""
            guard path.hasSuffix(".md") else{throw StorageError("需要 Markdown 路径")}
            try batch.write(Data(raw.utf8),path)
            if path.hasSuffix(".textbundle/text.md"){
                try batch.write(Data(#"{"version":2,"type":"net.daringfireball.markdown","transient":false,"creatorIdentifier":"app.folio.localnotes"}"#.utf8),String(path.dropLast(7))+"info.json")
            }
        case "batchMedia":
            let file=try store.resource(raw)
            let path=args["path"] as? String ?? ""
            guard path.hasSuffix("/"+file.lastPathComponent) else{throw StorageError("无效的附件路径")}
            try FileManager.default.copyItem(at:file,to:batch.path(path))
        case "endBatch":
            defer{self.batch=nil}
            if raw=="save"{
                try batch.files.moveItem(at:batch.temp,to:batch.output)
                if testing{
                    let paths=try batch.files.subpathsOfDirectory(atPath:batch.output.path)
                    var examples=[String:String]()
                    for path in paths.prefix(50) where path.hasSuffix(".md"){
                        examples[path]=try String(contentsOf:batch.output.appendingPathComponent(path),encoding:.utf8)
                    }
                    testBatch=["paths":paths,"examples":examples]
                }
                reply(batch.output.lastPathComponent,nil);return
            }
        default: throw StorageError("未知导出请求")
        }
        reply(true,nil)
    }
}
