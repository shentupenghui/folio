import AppKit

// The live database always stays local. Only complete, self-contained archives go to the selected folder.
final class FolderBackup {
    let storage:Storage
    let defaults:UserDefaults
    private var running=false
    private var pending=false
    private var problem=""
    private var timer:Timer?
    private var token=UUID()
    private var bookmark:Data? { defaults.data(forKey:"folderBookmark") }
    private var folderLabel:String { defaults.string(forKey:"folderLabel") ?? "" }
    init(store:Storage, preferences:UserDefaults = .standard) {
        storage=store
        defaults=preferences
    }
    var status:[String:Any] {
        ["enabled":bookmark != nil,"folder":folderLabel,"busy":running,
         "updated":defaults.double(forKey:"lastFolderBackup"),"pending":pending,"error":problem]
    }
    func use(_ folder:URL) throws {
        let local=storage.root.standardizedFileURL.resolvingSymlinksInPath().path
        let dest=folder.standardizedFileURL.resolvingSymlinksInPath().path
        guard dest != local && !dest.hasPrefix(local+"/") else {throw StorageError("请选择资料库之外的目录。")}
        let data=try folder.bookmarkData(options:.minimalBookmark,includingResourceValuesForKeys:nil,relativeTo:nil)
        disable()
        defaults.set(data,forKey:"folderBookmark")
        defaults.set(dest,forKey:"folderLabel")
        defaults.set(String(UUID().uuidString.prefix(8)),forKey:"folderID")
        pending=true
    }
    func disable(){
        token=UUID()
        timer?.invalidate()
        timer=nil
        pending=false
        problem=""
        for key in ["folderBookmark","folderLabel","folderID","lastFolderBackup"]{defaults.removeObject(forKey:key)}
    }
    func changed(){
        guard bookmark != nil else {return}
        pending=true
        schedule(after:30)
    }
    private func schedule(after:TimeInterval) {
        if timer != nil || running {return}
        timer=Timer.scheduledTimer(withTimeInterval:after,repeats:false){ [weak self] _ in
            self?.timer=nil
            self?.run()
        }
    }
    func run(_ done:(([String:Any])->Void)?=nil) {
        guard !running,let data=bookmark,let id=defaults.string(forKey:"folderID") else {done?(status);return}
        let snapshot:String
        do {
            guard let source=try storage.library.read(adopt:false) else {throw StorageError("资料库尚未就绪")}
            snapshot=source
        }catch{
            problem=error.localizedDescription
            pending=true
            schedule(after:90)
            done?(status);return
        }
        timer?.invalidate();timer=nil
        let chosen=token
        let day=Calendar.current.component(.weekday,from:Date())
        pending=false;running=true
        DispatchQueue.global(qos:.utility).async { [self] in
            let errorMessage:String
            do {
                var stale=false
                let folder=try URL(resolvingBookmarkData:data,options:[.withoutUI,.withoutMounting],relativeTo:nil,bookmarkDataIsStale:&stale)
                guard try folder.resourceValues(forKeys:[.isDirectoryKey]).isDirectory == true else {
                    throw StorageError("请重新连接共享文件夹。")
                }
                let url=folder.appendingPathComponent("折页-\(id)-\(day).json")
                try storage.export(snapshot,to:url,backup:true)
                errorMessage=""
            }catch{
                errorMessage="无法写入备份，连接文件夹后将自动重试。"+error.localizedDescription
            }
            DispatchQueue.main.async { [self] in
                running=false
                if token==chosen {
                    problem=errorMessage
                    if errorMessage.isEmpty {defaults.set(Date().timeIntervalSince1970*1000,forKey:"lastFolderBackup")}
                    else {pending=true}
                }
                if pending {schedule(after:problem.isEmpty ? 30:90)}
                done?(status)
            }
        }
    }
}
