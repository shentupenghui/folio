import Foundation
import SQLite3

// JSON is the interchange format. Only the metadata and changed blocks are written to SQLite.
final class Library {
    typealias Object = [String:Any]
    private var handle: OpaquePointer?
    private var generation = ""
    private var indexed = false
    private var lastAuto = [String:Date]()
    private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    private var error: StorageError {
        StorageError(handle.map { String(cString:sqlite3_errmsg($0)) } ?? "无法打开资料库")
    }
    deinit { sqlite3_close(handle) }
    init(file:URL) throws {
        guard sqlite3_open_v2(file.path,&handle,SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX,nil) == SQLITE_OK else { throw error }
        sqlite3_busy_timeout(handle,3000)
        try query("PRAGMA foreign_keys=ON")
        try query("PRAGMA journal_mode=WAL")
        try query("PRAGMA synchronous=FULL")
        try query("CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL, revision INTEGER NOT NULL)")
        try query("CREATE TABLE IF NOT EXISTS documents (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, header TEXT NOT NULL)")
        try query("""
            CREATE TABLE IF NOT EXISTS blocks (
              doc TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
              id TEXT NOT NULL, rank INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(doc,id))
            """)
        try query("CREATE INDEX IF NOT EXISTS blocks_order ON blocks(doc,rank)")
        try query("""
            CREATE TABLE IF NOT EXISTS versions (
              seq INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
              created INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL)
            """)
        try query("CREATE INDEX IF NOT EXISTS versions_idx ON versions(doc,seq)")
        try query("CREATE TABLE IF NOT EXISTS lookup (doc TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, content TEXT NOT NULL)")
        do {
            try query("CREATE VIRTUAL TABLE IF NOT EXISTS fulltext USING fts5(doc UNINDEXED, content, tokenize='trigram')")
            indexed = true
        } catch {
            // Systems without the trigram tokenizer still use substring search.
            indexed = false
        }
    }
    @discardableResult private func query(_ sql:String,_ args:[String] = []) throws -> [[String]] {
        var statement:OpaquePointer?
        guard sqlite3_prepare_v2(handle,sql,-1,&statement,nil)==SQLITE_OK else { throw error }
        defer { sqlite3_finalize(statement) }
        for (j,arg) in args.enumerated() {
            let result = arg.withCString { sqlite3_bind_text(statement,Int32(j+1),$0,Int32(arg.utf8.count),transient) }
            if result != SQLITE_OK { throw error }
        }
        var rows=[[String]]()
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_DONE: return rows
            case SQLITE_ROW:
                rows.append((0..<sqlite3_column_count(statement)).map { index -> String in
                    guard let bytes = sqlite3_column_text(statement,index) else { return "" }
                    return String(decoding:UnsafeBufferPointer(start:bytes,count:Int(sqlite3_column_bytes(statement,index))),as:UTF8.self)
                })
            default: throw error
            }
        }
    }
    private func revision() throws -> String {
        try query("SELECT revision FROM workspace WHERE id=1").first?.first ?? "0"
    }
    private func transaction(_ work:() throws->Void) throws {
        try query("BEGIN IMMEDIATE")
        do {
            guard generation == (try revision()) else { throw StorageError("其他窗口已改动资料库。请先导出备份，再重新打开。") }
            try work()
            try query("UPDATE workspace SET revision=revision+1 WHERE id=1")
            let next = try revision()
            try query("COMMIT")
            generation = next
        } catch {
            _ = try? query("ROLLBACK")
            lastAuto.removeAll()
            throw error
        }
    }
    private func json(_ value:Any) throws -> String {
        let bytes=try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes])
        return String(decoding:bytes,as:UTF8.self)
    }
    private func object(_ text:String) throws -> Object {
        guard let value=try JSONSerialization.jsonObject(with:Data(text.utf8)) as? Object else { throw StorageError("无效的数据格式") }
        return value
    }
    private func assemble(_ header:String,_ blocks:[String]) -> String {
        String(header.dropLast()) + ",\"body\":{\"type\":\"doc\",\"content\":[" + blocks.joined(separator:",") + "]}}"
    }
    // Read a consistent snapshot, including note order, even if another instance is running.
    func read(adopt:Bool=true) throws -> String? {
        try query("BEGIN")
        defer { _ = try? query("END") }
        let current = try revision()
        if !adopt && generation != current { throw StorageError("资料库已更改，请重新打开。") }
        guard let meta=try query("SELECT data FROM workspace WHERE id=1").first?.first else {
            generation = current
            return nil
        }
        var blocks=[String:[String]]()
        for row in try query("SELECT doc,data FROM blocks ORDER BY doc,rank") { blocks[row[0],default:[]].append(row[1]) }
        let docs=try query("SELECT id,header FROM documents ORDER BY seq DESC").map { assemble($0[1],blocks[$0[0]] ?? []) }
        generation = current
        return String(meta.dropLast()) + ",\"notes\":[" + docs.joined(separator:",") + "]}"
    }
    func history(_ id:String) throws -> String {
        let rows = try query("SELECT seq,created,kind,data FROM versions WHERE doc=? ORDER BY seq DESC",[id])
        let entries = try rows.map { row -> Object in
            let n = try object(row[3])
            return ["id":row[0],"date":row[1],"kind":row[2],"title":n["title"] as? String ?? ""]
        }
        return try json(entries)
    }
    func version(_ id:String,_ key:String) throws -> String {
        guard let data=try query("SELECT data FROM versions WHERE doc=? AND seq=?",[id,key]).first?.first else { throw StorageError("未找到该版本") }
        return data
    }
    func checkpoint(_ id:String, kind:String) throws {
        try transaction {
            guard let header=try query("SELECT header FROM documents WHERE id=?",[id]).first?.first else { throw StorageError("请先保存文档") }
            let blocks=try query("SELECT data FROM blocks WHERE doc=? ORDER BY rank",[id]).map{$0[0]}
            try record(id,kind,assemble(header,blocks))
        }
    }
    private func record(_ id:String,_ kind:String,_ raw:String) throws {
        let ms=String(Int64(Date().timeIntervalSince1970 * 1000))
        try query("INSERT INTO versions(doc,created,kind,data) VALUES(?,?,?,?)",[id,ms,kind,raw])
        try query("DELETE FROM versions WHERE doc=? AND seq NOT IN (SELECT seq FROM versions WHERE doc=? ORDER BY seq DESC LIMIT 50)",[id,id])
        lastAuto[id]=Date()
    }
    func search(_ term:String) throws -> [String] {
        let s=term.lowercased()
        if indexed && s.unicodeScalars.count>=3 && !s.contains("\u{0}") {
            let escaped="\"" + s.replacingOccurrences(of:"\"",with:"\"\"") + "\""
            return try query("SELECT doc FROM fulltext WHERE content MATCH ?",[escaped]).map{$0[0]}
        }
        return try query("SELECT doc FROM lookup WHERE instr(content,?)>0",[s]).map{$0[0]}
    }
    func write(_ raw:String, reset:Bool=false) throws {
        let patch=try object(raw)
        guard let notes=patch["notes"] as? [Object] else { throw StorageError("文档列表无效") }
        let erased=patch["erased"] as? [String] ?? []
        try transaction {
            if reset {
                try query("DELETE FROM documents")
                if indexed { try query("DELETE FROM fulltext") }
                lastAuto.removeAll()
            }
            if let meta=patch["meta"] as? Object {
                guard meta["version"] as? Int == 1, meta["folders"] is [Object], meta["name"] is String else { throw StorageError("空间格式错误") }
                try query("INSERT INTO workspace(id,data,revision) VALUES(1,?,0) ON CONFLICT(id) DO UPDATE SET data=excluded.data",[try json(meta)])
            } else if generation=="0" || reset { throw StorageError("缺少空间设置") }
            for id in erased {
                try query("DELETE FROM documents WHERE id=?",[id])
                if indexed { try query("DELETE FROM fulltext WHERE doc=?",[id]) }
                lastAuto[id]=nil
            }
            for note in notes.reversed() { try writeNote(note) }
        }
    }
    private func writeNote(_ entry:Object) throws {
        guard let header=entry["header"] as? Object, let id=header["id"] as? String,
              header["title"] is String, header["modified"] is NSNumber,
              let blocks=entry["blocks"] as? [Object], let searchable=entry["text"] as? String
        else { throw StorageError("文档内容不完整") }
        let old=try query("SELECT header FROM documents WHERE id=?",[id]).first?.first
        let rows=try query("SELECT id,rank,data FROM blocks WHERE doc=? ORDER BY rank",[id])
        var existing=Dictionary(uniqueKeysWithValues:rows.map{($0[0],$0)})
        let head=try json(header)
        var edits=[[String]](), seen=Set<String>()
        for (rank,block) in blocks.enumerated() {
            guard let attrs=block["attrs"] as? Object, let bid=attrs["bid"] as? String,!bid.isEmpty, seen.insert(bid).inserted else {
                throw StorageError("内容块缺少独立标识，已取消本次保存。")
            }
            let row=[bid,String(rank),try json(block)]
            if existing.removeValue(forKey:bid) != row { edits.append(row) }
        }
        if let before=old, head != before || !edits.isEmpty || !existing.isEmpty {
            if Date().timeIntervalSince(lastAuto[id] ?? .distantPast) >= 180 {
                try record(id,"自动保存",assemble(before,rows.map{$0[2]}))
            }
        }
        if head != old {
            try query("INSERT INTO documents(id,header) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET header=excluded.header",[id,head])
        }
        for bid in existing.keys { try query("DELETE FROM blocks WHERE doc=? AND id=?",[id,bid]) }
        for row in edits {
            try query("""
              INSERT INTO blocks(doc,id,rank,data) VALUES(?,?,?,?)
              ON CONFLICT(doc,id) DO UPDATE SET rank=excluded.rank,data=excluded.data
              """,[id]+row)
        }
        let text=searchable.lowercased()
        if try query("SELECT content FROM lookup WHERE doc=?",[id]).first?.first != text {
            try query("INSERT INTO lookup(doc,content) VALUES(?,?) ON CONFLICT(doc) DO UPDATE SET content=excluded.content",[id,text])
            if indexed {
                try query("DELETE FROM fulltext WHERE doc=?",[id])
                try query("INSERT INTO fulltext(doc,content) VALUES(?,?)",[id,text])
            }
        }
    }
}
