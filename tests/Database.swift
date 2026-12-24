import Foundation
import SQLite3

@main struct Test {
    static func main() throws {
        let session=FileManager.default.temporaryDirectory.appendingPathComponent("FolioDBTest-"+UUID().uuidString)
        let suite="app.folio.test."+UUID().uuidString
        defer {
            UserDefaults.standard.removePersistentDomain(forName:suite)
            do { try FileManager.default.removeItem(at:session) }
            catch { print("Test cleanup failed:",error.localizedDescription) }
        }
        let dir=session.appendingPathComponent("Local")
        let store=Storage(test:true,directory:dir)
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
        let original=#"{"version":1,"folders":[],"name":"旧空间","notes":[{"id":"n","title":"中文标题","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"旧笔记"}]}]},"modified":1,"folder":""}]}"#
        try Data(original.utf8).write(to:store.legacy)
        let migrated=try store.load()
        precondition(migrated.raw==original && migrated.bootstrap)
        let patch=#"{"meta":{"version":1,"folders":[],"name":"旧空间"},"notes":[{"header":{"id":"n","title":"中文标题","modified":1,"folder":""},"blocks":[{"type":"paragraph","attrs":{"bid":"b"},"content":[{"type":"text","text":"旧笔记"}]},{"type":"paragraph","attrs":{"bid":"c"}}],"text":"中文标题 旧笔记"}]}"#
        try store.save(patch)
        let other=Storage(test:true,directory:dir)
        let reopened=try other.load()
        precondition(!reopened.bootstrap && reopened.raw.contains("旧笔记"))
        var handle:OpaquePointer?
        precondition(sqlite3_open(store.file.path,&handle)==SQLITE_OK)
        defer { sqlite3_close(handle) }
        precondition(sqlite3_exec(handle,"CREATE TRIGGER unchanged BEFORE UPDATE ON blocks WHEN old.id='c' BEGIN SELECT RAISE(ABORT,'untouched block was written'); END",nil,nil,nil)==SQLITE_OK)
        let stable=try store.load()
        let update=patch.replacingOccurrences(of:"旧笔记",with:"最新笔记")
        try store.save(update)
        let ids=try store.library.search("最新笔记")
        let short=try store.library.search("最新")
        precondition(ids==["n"] && short==ids)
        do {try other.save(patch);fatalError("conflict not rejected")}catch {}
        let prior=try store.library.version("n","1")
        precondition(prior.contains("旧笔记"))
        do {try store.save(update.replacingOccurrences(of:"\"c\"",with:"\"b\""));fatalError("duplicate block committed")}catch {}
        let check=try store.load()
        precondition(check.raw.contains("最新笔记") && stable.raw.contains("旧笔记"))
        let untouched=try String(contentsOf:store.legacy,encoding:.utf8)
        precondition(untouched==original)
        for _ in 0..<55 {try store.library.checkpoint("n",kind:"手动保存")}
        let list=try store.library.history("n")
        let versions=try JSONSerialization.jsonObject(with:Data(list.utf8)) as! [[String:Any]]
        precondition(versions.count==50)
        try store.save(patch,replacing:true)
        let after=try store.load()
        precondition(after.raw==stable.raw)
        print("PASS JSON migration, SQLite restart, untouched block, FTS5, concurrent writer, history, rollback, retention, replace")
        let destination=session.appendingPathComponent("Backup")
        let prefs=UserDefaults(suiteName:suite)!
        let backup=FolderBackup(store:store,preferences:prefs)
        try FileManager.default.createDirectory(at:destination,withIntermediateDirectories:true)
        try backup.use(destination)
        func run() -> [String:Any] {
            var status:[String:Any]?
            backup.run { status=$0 }
            let end=Date().addingTimeInterval(6)
            while status==nil && end>Date(){RunLoop.main.run(until:Date().addingTimeInterval(0.02))}
            return status!
        }
        let success=run()
        precondition(success["error"] as? String=="")
        let archive=try FileManager.default.contentsOfDirectory(at:destination,includingPropertiesForKeys:nil).first!
        let raw=try store.readBackup(Data(contentsOf:archive))
        precondition(raw==after.raw)
        let originalBookmark=prefs.data(forKey:"folderBookmark")!
        // Simulate an unreachable mount by pointing the bookmark at an inaccessible path.
        let absent=destination.appendingPathComponent("offline")
        try FileManager.default.createDirectory(at:absent,withIntermediateDirectories:true)
        try backup.use(absent)
        try FileManager.default.removeItem(at:absent)
        let offline=run()
        precondition(offline["pending"] as? Bool==true && offline["error"] as? String != "")
        try store.save(update)
        prefs.set(originalBookmark,forKey:"folderBookmark")
        let online=run()
        precondition(online["error"] as? String=="")
        let all=try FileManager.default.contentsOfDirectory(at:destination,includingPropertiesForKeys:nil)
        let contents=try all.map{try store.readBackup(Data(contentsOf:$0))}
        precondition(contents.contains(where:{$0.contains("最新笔记")}))
        backup.disable()
        print("PASS folder archive, disconnected path, local writing, reconnect and backup")
        let bytes=Data("This is an attachment.\n折页".utf8)
        let resource=try store.addFile(bytes,name:"笔记 TXT.txt")
        let local=try store.resource(resource)
        let copy=try Data(contentsOf:local)
        precondition(local.pathExtension=="txt" && copy==bytes)
        do {_ = try store.resource("folio-file://local/../../notes.txt");fatalError("invalid file name accepted")}catch{}
        let withAttachment=after.raw.replacingOccurrences(of:"旧笔记",with:resource)
        let out=dir.appendingPathComponent("archive.json")
        try store.export(withAttachment,to:out,backup:true)
        let decoded=try store.readBackup(Data(contentsOf:out))
        let match=decoded.range(of:"folio-file://local/[A-Fa-f0-9-]+\\.txt",options:.regularExpression)!
        let newLink=String(decoded[match])
        let restored=try Data(contentsOf:store.resource(newLink))
        precondition(resource != newLink && restored==bytes)
        print("PASS attachment file validation and byte-for-byte backup restore")
        let protected=dir.appendingPathComponent("locked.json")
        let password="Folio.test.2026"
        try store.export(withAttachment,to:protected,backup:true,password:password)
        let sealed=try Data(contentsOf:protected)
        precondition(Archive.encrypted(sealed))
        do{_ = try Archive.unseal(sealed,password:"bad");fatalError("incorrect password accepted")}catch{}
        var changed=sealed
        changed[changed.count-3] ^= 1
        do{_ = try Archive.unseal(changed,password:password);fatalError("broken encrypted archive accepted")}catch{}
        let verified=try Archive.validate(Archive.check(Archive.unseal(sealed,password:password)))
        precondition(verified==withAttachment)
        var regular=try object(Data(contentsOf:out))
        regular["attachments"]=[String:String]()
        do{_ = try Archive.check(canonical(regular));fatalError("broken archive accepted")}catch{}
        print("PASS encrypted backup, wrong password, integrity verification, attachment restore")
        let vaultDir=session.appendingPathComponent("Portable")
        let mediaNote=update.replacingOccurrences(of:"最新笔记",with:resource).replacingOccurrences(of:"\"bid\":\"b\"",with:"\"bid\":\"b\",\"src\":\"\(resource)\"")
        try store.save(mediaNote)
        let folder=Portable(store,defaultFolder:vaultDir)
        folder.start()
        precondition(folder.problem.isEmpty)
        let old=try Data(contentsOf:folder.manifest)
        let second=Portable(store,defaultFolder:vaultDir)
        second.start()
        precondition(second.problem.isEmpty)
        let (raw2,_)=try second.read(vaultDir)
        precondition(raw2.contains(resource))
        try Data("external contents".utf8).write(to:folder.manifest)
        folder.update()
        let disk=try String(contentsOf:folder.manifest,encoding:.utf8)
        precondition(!folder.problem.isEmpty && disk=="external contents")
        try old.write(to:folder.manifest)
        let copyFile=vaultDir.appendingPathComponent("Attachments/"+local.lastPathComponent)
        try Data("bad".utf8).write(to:copyFile)
        do{_ = try second.read(vaultDir);fatalError("damaged media accepted")}catch{}
        print("PASS portable folder, reopen, external changes preserved, missing media rejected")
    }
}
