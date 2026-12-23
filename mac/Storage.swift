import Foundation
import WebKit

struct StorageError: LocalizedError {
    let message: String
    init(_ msg: String) { message = msg }
    var errorDescription: String? { message }
}

final class Storage: NSObject, WKURLSchemeHandler {
    private let fs = FileManager.default
    let root: URL
    var file: URL { root.appendingPathComponent("Folio.sqlite") }
    var legacy: URL { root.appendingPathComponent("workspace.json") }
    var photos: URL { root.appendingPathComponent("Images") }
    var files: URL { root.appendingPathComponent("Attachments") }
    var backups: URL { root.appendingPathComponent("Snapshots") }
    private var db: Library?
    private var lastSnapshot = Date()
    private let mime = ["jpg":"image/jpeg", "png":"image/png", "gif":"image/gif", "webp":"image/webp"]
    init(test: Bool, directory:URL?=nil) {
        let base = FileManager.default.urls(for:.applicationSupportDirectory, in:.userDomainMask).first!
        root = directory ?? (test ? FileManager.default.temporaryDirectory.appendingPathComponent("FolioTest-" + UUID().uuidString) : base.appendingPathComponent("Folio"))
    }
    var library:Library {
        get throws {
            guard let db = db else { throw StorageError("资料库尚未加载") }
            return db
        }
    }
    func load() throws -> (raw:String, bootstrap:Bool) {
        try fs.createDirectory(at:photos, withIntermediateDirectories:true)
        try fs.createDirectory(at:files, withIntermediateDirectories:true)
        try fs.createDirectory(at:backups, withIntermediateDirectories:true)
        if db == nil { db = try Library(file:file) }
        if let raw = try library.read() {
            try validate(raw)
            return (raw,false)
        }
        guard fs.fileExists(atPath:legacy.path) else { return ("",true) }
        let raw = try String(contentsOf:legacy,encoding:.utf8)
        try validate(raw)
        // Migration is committed only after the editor has checked the legacy structure.
        return (raw,true)
    }
    private func validate(_ raw:String) throws {
        guard let dict = try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any],
              dict["version"] as? Int == 1, dict["notes"] is [[String:Any]], dict["folders"] is [[String:Any]]
        else { throw StorageError("资料库格式错误，已停止写入，原文件保留。") }
    }
    func save(_ patch:String, replacing:Bool = false) throws {
        if replacing || Date().timeIntervalSince(lastSnapshot) >= 3600 {
            if let raw=try library.read(adopt:false) {
                let name="Folio-\(Int(Date().timeIntervalSince1970*1000)).json"
                try Data(raw.utf8).write(to:backups.appendingPathComponent(name),options:.atomic)
                let old=try fs.contentsOfDirectory(atPath:backups.path).filter{$0.hasPrefix("Folio-") && $0.hasSuffix(".json")}.sorted().dropLast(20)
                for item in old { try? fs.removeItem(at:backups.appendingPathComponent(item)) }
            }
            lastSnapshot=Date()
        }
        try library.write(patch,reset:replacing)
    }
    private func validName(_ name:String) -> Bool {
        let parts = name.components(separatedBy:".")
        return parts.count == 2 && UUID(uuidString:parts[0]) != nil && mime[parts[1]] != nil
    }
    private func validFile(_ name:String)->Bool {
        let parts=name.components(separatedBy:".")
        return parts.count==2 && UUID(uuidString:parts[0]) != nil &&
            parts[1].range(of:"^[a-z0-9]{1,12}$",options:.regularExpression) != nil
    }
    func addFile(_ data:Data,name:String)throws -> String {
        guard data.count<=64*1024*1024 else {throw StorageError("附件大小上限为 64 MB。")}
        let ext=(name as NSString).pathExtension.lowercased()
        let key=UUID().uuidString+"."+(ext.range(of:"^[a-z0-9]{1,12}$",options:.regularExpression) == nil ? "bin":ext)
        try data.write(to:files.appendingPathComponent(key),options:.atomic)
        return "folio-file://local/"+key
    }
    func resource(_ link:String)throws -> URL {
        guard let parsed=URL(string:link),parsed.host=="local" else {throw StorageError("无效的本机资源")}
        let name=parsed.lastPathComponent
        var url:URL
        if parsed.scheme=="folio-file",validFile(name){url=files.appendingPathComponent(name)}
        else if parsed.scheme=="folio-image",validName(name){url=photos.appendingPathComponent(name)}
        else {throw StorageError("无效的附件地址")}
        guard fs.fileExists(atPath:url.path),url.resolvingSymlinksInPath().deletingLastPathComponent()==url.deletingLastPathComponent().resolvingSymlinksInPath() else {
            throw StorageError("找不到附件，可能已被移动。")
        }
        return url
    }
    func addImage(_ value:String) throws -> String {
        let pair = value.components(separatedBy:";base64,")
        guard pair.count == 2, let ext = mime.first(where:{"data:" + $0.value == pair[0]})?.key,
              let data = Data(base64Encoded:pair[1]), data.count <= 25_000_000 else { throw StorageError("请使用 25 MB 以内的 JPG、PNG、GIF 或 WebP 图片。") }
        let name = UUID().uuidString + "." + ext
        try data.write(to:photos.appendingPathComponent(name),options:.atomic)
        return "folio-image://local/" + name
    }
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "local", validName(url.lastPathComponent),
              let data = try? Data(contentsOf:photos.appendingPathComponent(url.lastPathComponent)) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(URLResponse(url:url,mimeType:mime[url.pathExtension],expectedContentLength:data.count,textEncodingName:nil))
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
    func export(_ raw:String, to url:URL, backup:Bool,password:String?=nil) throws {
        var output = raw
        var images = [String:String]()
        for name in try fs.contentsOfDirectory(atPath:photos.path) where validName(name) {
            let link = "folio-image://local/" + name
            if !raw.contains(link) { continue }
            let encoded = try Data(contentsOf:photos.appendingPathComponent(name)).base64EncodedString()
            if backup { images[name] = encoded }
            else {
                let type = mime[(name as NSString).pathExtension]!
                output = output.replacingOccurrences(of:link,with:"data:\(type);base64,\(encoded)")
            }
        }
        if backup {
            try validate(raw)
            var attachments=[String:String]()
            for name in try fs.contentsOfDirectory(atPath:files.path) where validFile(name) && raw.contains("folio-file://local/"+name) {
                attachments[name]=try Data(contentsOf:resource("folio-file://local/"+name)).base64EncodedString()
            }
            let fields:Fields=["format":2,"workspace":raw, "images":images,"attachments":attachments]
            _=try Archive.validate(fields)
            var data=try Archive.wrap(fields)
            if let password=password{data=try Archive.seal(data,password:password)}
            try data.write(to:url,options:.atomic)
        } else {
            try Data(output.utf8).write(to:url,options:.atomic)
        }
    }
    func readBackup(_ data:Data) throws -> String {
        let obj=try Archive.check(data)
        if obj["workspace"] != nil { _=try Archive.validate(obj) }
        var raw = obj["workspace"] as? String ?? String(decoding:data,as:UTF8.self)
        try validate(raw)
        if let attachments=obj["attachments"] as? [String:String] {
            for (name,b64) in attachments {
                guard validFile(name),let data=Data(base64Encoded:b64) else {throw StorageError("备份中的附件无效。")}
                let link=try addFile(data,name:name)
                raw=raw.replacingOccurrences(of:"folio-file://local/"+name,with:link)
            }
        }
        if let images = obj["images"] as? [String:String] {
            for (name,b64) in images {
                guard validName(name), let type = mime[(name as NSString).pathExtension] else { throw StorageError("备份中的图片名称无效。") }
                let newLink = try addImage("data:" + type + ";base64," + b64)
                raw = raw.replacingOccurrences(of:"folio-image://local/"+name,with:newLink)
            }
        }
        return raw
    }
}
