import AppKit
import EventKit
import UserNotifications
import UniformTypeIdentifiers

final class Extras:NSObject,UNUserNotificationCenterDelegate {
    unowned let host:FolioApp
    let calendar=EKEventStore()
    let fm=FileManager.default
    var staged:Data?
    lazy var notices=AlertQueue(host.localPrefs)
    private var testGeneration=0
    private var testReads=0
    var sources=[String:URL]()
    private var responses=[([String:String],()->Void)]()
    private var handling=false
    init(_ app:FolioApp){host=app;super.init()}
    func start(){
        guard host.ready,!handling,!responses.isEmpty else{return}
        handling=true
        let (info,done)=responses.removeFirst()
        let action=info["action"] ?? "open"
        if action=="open"{host.showMain()}
        host.web.callAsyncJavaScript("return await window.folioAlertAction(info)",arguments:["info":info],in:nil,in:.page){ [self] result in
            if case .failure = result {host.showMain()}
            done()
            handling=false
            start()
        }
    }
    func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification,withCompletionHandler done:@escaping (UNNotificationPresentationOptions)->Void){done([.banner,.sound])}
    func userNotificationCenter(_ center:UNUserNotificationCenter,didReceive response:UNNotificationResponse,withCompletionHandler done:@escaping ()->Void){
        guard var info=response.notification.request.content.userInfo as? [String:String],
              response.actionIdentifier != UNNotificationDismissActionIdentifier else{done();return}
        let action=response.actionIdentifier
        info["action"]=["later","complete","resolve"].contains(action) ? action:"open"
        let payload=info
        DispatchQueue.main.async {
            self.responses.append((payload,done))
            self.start()
        }
    }
    var preferences:Fields {
        let prefs=host.localPrefs
        return ["connected":prefs.bool(forKey:"calendarConnected"),
                "minutes":prefs.object(forKey:"calendarMinutes") as? Int ?? 5,
                "dueTime":prefs.string(forKey:"dueTime") ?? "09:00",
                "dueLog":notices.dueLog]
    }
    func install(){
        guard !testing else{return}
        let center=UNUserNotificationCenter.current()
        center.delegate=self
        let later=UNNotificationAction(identifier:"later",title:"10 分钟后提醒",options:[])
        let complete=UNNotificationAction(identifier:"complete",title:"完成待办",options:[.authenticationRequired])
        let resolve=UNNotificationAction(identifier:"resolve",title:"标为已解决",options:[.authenticationRequired])
        center.setNotificationCategories([
            UNNotificationCategory(identifier:"folio.task",actions:[later,complete],intentIdentifiers:[],options:[]),
            UNNotificationCategory(identifier:"folio.reminder",actions:[later,resolve],intentIdentifiers:[],options:[])
        ])
        NotificationCenter.default.addObserver(self,selector:#selector(storeChanged),name:.EKEventStoreChanged,object:calendar)
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(wokeUp),name:NSWorkspace.didWakeNotification,object:nil)
    }
    @objc func storeChanged(_ notification:Notification){
        guard host.ready,host.localPrefs.bool(forKey:"calendarConnected") else{return}
        host.web.evaluateJavaScript("window.folioCalendarChanged?.()")
    }
    @objc func wokeUp(_ notification:Notification){resume()}
    func resume(){
        if host.ready {host.web.evaluateJavaScript("window.folioResume?.()")}
    }
    private var hasCalendarAccess:Bool {
        let state=EKEventStore.authorizationStatus(for:.event)
        if #available(macOS 14.0,*){return state == .fullAccess}
        return state == .authorized
    }
    func calendarSources(_ args:Fields,_ reply:@escaping Response){
        if let ids=args["selected"] as? [String], !ids.isEmpty{
            if args["all"] as? Bool == true { host.localPrefs.removeObject(forKey:"calendarIDs") }
            else { host.localPrefs.set(ids,forKey:"calendarIDs") }
        }
        let chosen=host.localPrefs.stringArray(forKey:"calendarIDs")
        let values:[(String,String)] = testing ? [("work","工作"),("home","个人")] : calendar.calendars(for:.event).map{($0.calendarIdentifier,$0.source.title+" · "+$0.title)}
        reply(values.map{id,title -> Fields in ["id":id,"title":title,"selected":chosen?.contains(id) ?? true]},nil)
    }
    func events(_ args:Fields,_ reply:@escaping Response){
        let ids=host.localPrefs.stringArray(forKey:"calendarIDs")
        guard let from=args["start"] as? Double,let to=args["end"] as? Double,to>from,to-from<=34*86400000 else{reply(nil,"请选择月份。");return}
        let fetch: (Bool,Error?)->Void={ [self] ok,err in
            DispatchQueue.main.async{ [self] in
                guard ok else{reply(nil,err?.localizedDescription ?? "请在系统设置中允许折页读取日历。");return}
                let selected=ids.map{ids in calendar.calendars(for:.event).filter{ids.contains($0.calendarIdentifier)}}
                if selected?.isEmpty == true {reply([Fields](),nil);return}
                let query=calendar.predicateForEvents(withStart:Date(timeIntervalSince1970:from/1000),end:Date(timeIntervalSince1970:to/1000),calendars:selected)
                let rows=calendar.events(matching:query).sorted{$0.startDate<$1.startDate}.map{ ev -> Fields in
                    let item=ev.calendarItemIdentifier
                    let recurring=ev.isDetached || ev.hasRecurrenceRules
                    let occurrence=Int((ev.occurrenceDate ?? ev.startDate).timeIntervalSince1970)
                    let suffix=recurring ? "#\(occurrence)":""
                    let stable="event:\(item.utf8.count):\(item)"+suffix
                    let external=ev.calendarItemExternalIdentifier.map{"\($0.utf8.count):\($0)"+suffix} ?? ""
                    return ["id":stable,"legacy":item+"-"+String(Int(ev.startDate.timeIntervalSince1970)),"item":item,"external":external,"recurring":recurring,"original":item+"-"+String(occurrence),"title":ev.title ?? "无标题事件","start":ev.startDate.timeIntervalSince1970*1000,"end":ev.endDate.timeIntervalSince1970*1000,"allDay":ev.isAllDay,"place":ev.location ?? ""]
                }
                reply(rows,nil)
            }
        }
        if testing{
            testReads+=1
            let offset:Double=to-from<90000000 ? 36000000:122400000
            let rows=[["title":testGeneration==0 ? "项目例会":"项目例会 · "+String(testGeneration),"id":"event-01","start":from+offset,"end":from+offset+3600000,"place":"会议室","allDay":false] as Fields,
                   ["title":"跨天日程","id":"event-02","start":from+5*86400000,"end":from+7*86400000,"place":"","allDay":true] as Fields]
            reply(rows.filter{ row in
                let source=(row["id"] as? String)=="event-01" ? "work":"home"
                return (ids?.contains(source) ?? true) && (row["start"] as! Double)<to
            },nil)
            return
        }
        if hasCalendarAccess{fetch(true,nil);return}
        guard args["interactive"] as? Bool == true else{reply(nil,"日历访问权限已关闭，请重新连接 Apple 日历");return}
        if #available(macOS 14.0,*){calendar.requestFullAccessToEvents(completion:fetch)}
        else{calendar.requestAccess(to:.event,completion:fetch)}
    }
    func bulk(_ inputs:[URL])throws->[Fields]{
        sources.removeAll()
        var result=[Fields](),seen=Set<String>()
        func add(_ url:URL,_ key:String)throws{
            let k=key.precomposedStringWithCanonicalMapping
            guard !seen.contains(k) else{return}
            let attr=try url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
            guard attr.isRegularFile==true,attr.isSymbolicLink != true else{return}
            seen.insert(k)
            if ["md","markdown","mdown"].contains(url.pathExtension.lowercased()){
                guard (attr.fileSize ?? 0)<=12_000_000 else{throw StorageError("文档过大："+url.lastPathComponent)}
                let text=try String(contentsOf:url,encoding:.utf8)
                result.append(["key":k,"text":text])
            }else if (attr.fileSize ?? 0)<=64*1024*1024{sources[k]=url}
        }
        for item in inputs{
            var dir:ObjCBool=false
            guard fm.fileExists(atPath:item.path,isDirectory:&dir) else{continue}
            if !dir.boolValue{try add(item,item.lastPathComponent);continue}
            let prefix=item.standardizedFileURL.path+"/"
            let tree=fm.enumerator(at:item,includingPropertiesForKeys:[.isRegularFileKey,.isSymbolicLinkKey],options:[.skipsHiddenFiles])
            while let url=tree?.nextObject() as? URL{
                guard url.standardizedFileURL.path.hasPrefix(prefix),url.resolvingSymlinksInPath().path.hasPrefix(item.resolvingSymlinksInPath().path+"/") else{continue}
                try add(url,item.lastPathComponent+"/"+String(url.standardizedFileURL.path.dropFirst(prefix.count)))
            }
        }
        return result.sorted{($0["key"] as! String)<($1["key"] as! String)}
    }
    func copyAssets(_ keys:[String])throws->Fields{
        var result=Fields()
        for key in Set(keys){
            guard let url=sources[key],(try url.resourceValues(forKeys:[.isSymbolicLinkKey])).isSymbolicLink != true else{continue}
            let data=try Data(contentsOf:url)
            let mime=["png":"png","jpeg":"jpeg","jpg":"jpeg","webp":"webp","gif":"gif"][url.pathExtension.lowercased()]
            let src:String
            if let mime=mime,data.count<=25_000_000{src=try host.store.addImage("data:image/"+mime+";base64,"+data.base64EncodedString())}
            else{src=try host.store.addFile(data,name:url.lastPathComponent)}
            result[key]=["src":src,"bytes":data.count,"name":url.lastPathComponent]
        }
        return result
    }
    func handle(_ action:String,_ raw:String,_ args:Fields,_ reply:@escaping Response)throws{
        let folder=host.portable
        switch action{
        case "portable":reply(folder.status,nil)
        case "retryFolder":folder.update();reply(folder.status,nil)
        case "revealFolder":
            guard FileManager.default.fileExists(atPath:folder.dir.path),NSWorkspace.shared.open(folder.dir) else{
                throw StorageError("无法打开笔记文件夹，请在设置中检查位置。")
            }
            reply(true,nil)
        case "chooseFolder","bulk","archive":
            if testing && action=="archive"{
                let data=try Data(contentsOf:host.store.root.appendingPathComponent("test.json"))
                staged=data;reply(["encrypted":Archive.encrypted(data)],nil);return
            }
            if testing && action=="bulk"{
                let source=try host.store.addImage("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
                try handle("testBulk",source,[:],reply);return
            }
            let panel=NSOpenPanel()
            panel.canChooseFiles=action=="bulk" || action=="archive"
            panel.canChooseDirectories=action != "archive"
            panel.canCreateDirectories=action=="chooseFolder"
            panel.allowsMultipleSelection=action=="bulk"
            panel.treatsFilePackagesAsDirectories=true
            if action=="chooseFolder"{
                host.openingFolder=nil
                panel.title="选择笔记文件夹"
                panel.prompt="选择"
                panel.directoryURL=folder.dir.deletingLastPathComponent()
                panel.message="空文件夹会收到当前笔记的明文副本，原文件保留。选择已有折页笔记的文件夹时，会先请你确认切换。"
                panel.treatsFilePackagesAsDirectories=false
            }else{
                panel.message=action=="bulk" ? "选择 Markdown 文件、TextBundle 或包含图片和附件的整个文件夹。":"选择一份折页完整备份。"
            }
            panel.beginSheetModal(for:host.window){ [self] res in
                guard res == .OK,let url=panel.url else{reply(false,nil);return}
                do{
                    if action=="chooseFolder"{
                        switch try folder.selectDirectory(url){
                        case .current:reply(["kind":"current","state":folder.status] as Fields,nil)
                        case .created:reply(["kind":"created","state":folder.status] as Fields,nil)
                        case .existing(let content,let stamp):
                            host.openingFolder=(url,stamp)
                            reply(["kind":"existing","content":content,"folder":url.path],nil)
                        }
                    }
                    if action=="bulk"{reply(try bulk(panel.urls),nil)}
                    if action=="archive"{
                        let data=try Data(contentsOf:url,options:.mappedIfSafe)
                        staged=data
                        reply(["encrypted":Archive.encrypted(data)],nil)
                    }
                }catch{reply(nil,error.localizedDescription)}
            }
        case "decodeArchive":
            guard let data=staged else{throw StorageError("请重新打开备份文件。")}
            let bytes=try Archive.unseal(data,password:raw)
            let box=try Archive.check(bytes)
            let saved=try Archive.validate(box)
            if args["inspect"] as? Bool==true {
                reply(["verified":box["format"] != nil,"raw":saved],nil)
            }else{
                var selected=box
                if let key=args["single"] as? String{
                    var space=try object(Data(saved.utf8))
                    guard let note=(space["notes"] as? [Fields])?.first(where:{$0["id"] as? String==key}) else{throw StorageError("找不到该文档。")}
                    space["notes"]=[note];space.removeValue(forKey:"templates")
                    let subset=String(decoding:try canonical(space),as:UTF8.self)
                    selected["workspace"]=subset
                    for type in ["attachments","images"]{
                        let assets=box[type] as? [String:String] ?? [:]
                        selected[type]=assets.filter{subset.contains($0.key)}
                    }
                }
                reply(try host.store.readBackup(Archive.wrap(selected)),nil)
                staged=nil
            }
        case "assetsForImport":reply(try copyAssets(args["keys"] as? [String] ?? []),nil)
        case "endImport":sources.removeAll();reply(true,nil)
        case "calendarSources":calendarSources(args,reply)
        case "events":events(args,reply)
        case "calendarPrefs":
            if let value=args["connected"] as? Bool {host.localPrefs.set(value,forKey:"calendarConnected")}
            if let minutes=args["minutes"] as? Int,[0,1,5,15,30].contains(minutes){host.localPrefs.set(minutes,forKey:"calendarMinutes")}
            reply(preferences,nil)
        case "setDueTime":
            guard raw.isEmpty || raw.range(of:"^([01][0-9]|2[0-3]):[0-5][0-9]$",options:.regularExpression) != nil else{throw StorageError("无效的提醒时间")}
            host.localPrefs.set(raw,forKey:"dueTime")
            reply(preferences,nil)
        case "askAlerts":notices.authorize(reply)
        case "notificationSettings":notices.settings{reply($0,nil)}
        case "testNotification":notices.testNotification(reply)
        case "notificationPanel":
            if !testing,let link=URL(string:"x-apple.systempreferences:com.apple.Notifications-Settings.extension"){
                reply(NSWorkspace.shared.open(link),nil)
            }else{reply(false,nil)}
        case "alerts":notices.replace(args["rows"] as? [Fields] ?? [],reply)
        case "testAlerts" where testing:
            if ["denied","allowed","new"].contains(raw){notices.simulatedPermission=raw}
            reply(notices.testRows(),nil)
        case "testConflict" where testing:
            guard raw.range(of:"^[A-Za-z0-9_-]+$",options:.regularExpression) != nil else{throw StorageError("ID")}
            let url=folder.dir.appendingPathComponent("documents/"+raw+".json")
            var note=try Archive.check(Data(contentsOf:url))
            note["title"]="另一台设备编辑"
            try Archive.wrap(note).write(to:url,options:.atomic)
            reply(true,nil)
        case "testCalendar" where testing:
            if raw=="change"{testGeneration+=1}
            reply(testReads,nil)
        case "clipboard":
            if testing{reply(#"{"url":"https://example.com/clip","text":"剪藏测试正文","title":"测试剪藏","images":[]}"#,nil);return}
            let text=NSPasteboard.general.string(forType:.string) ?? ""
            guard text.hasPrefix("FOLIO_CLIP_1\n") else{throw StorageError("剪贴板里没有折页剪藏内容，请先使用浏览器书签。")}
            reply(String(text.dropFirst(13)),nil)
        case "testBulk" where testing:
            let root=host.store.root.appendingPathComponent("书架")
            let item=root.appendingPathComponent("读书.textbundle")
            try fm.createDirectory(at:item.appendingPathComponent("assets"),withIntermediateDirectories:true)
            try Data("# 读书笔记\n\n![图](assets/a.png)\n\n[附件](assets/report.txt)\n\n[参考](../索引.md)".utf8).write(to:item.appendingPathComponent("text.md"))
            try Data("# 索引\n\n测试导入".utf8).write(to:root.appendingPathComponent("索引.md"))
            try Data("unique attachment content".utf8).write(to:item.appendingPathComponent("assets/report.txt"))
            try fm.copyItem(at:host.store.resource(raw),to:item.appendingPathComponent("assets/a.png"))
            reply(try bulk([root]),nil)
        default:reply(nil,"未知操作")
        }
    }
}

extension Extras {
    // User-initiated import only. Keep due-day components for all-day items
    // and never create, complete or delete an EKReminder.
    func readReminders(_ reply:@escaping Response){
        if testing {
            let samples:[Fields]=[
                ["id":"sample.apple.1","title":"领取装裱好的画","notes":"带上取件单","list":"生活","due":"2030-03-01","time":"16:30"],
                ["id":"sample.apple.2","title":"复核里程碑","notes":"","list":"工作","due":"","time":""]
            ]
            reply(samples,nil);return
        }
        let fetch:(Bool,Error?)->Void={ [self] allowed,error in
            DispatchQueue.main.async { [self] in
                guard allowed else{reply(nil,error?.localizedDescription ?? "提醒事项访问未获允许");return}
                let predicate=calendar.predicateForIncompleteReminders(withDueDateStarting:nil,ending:nil,calendars:nil)
                calendar.fetchReminders(matching:predicate){ values in
                    DispatchQueue.main.async {
                        guard let values=values else{reply(nil,"暂时无法读取提醒事项");return}
                        let rows=values.filter{!$0.isCompleted}.map{ r -> Fields in
                            var day="",time=""
                            if let c=r.dueDateComponents,let y=c.year,let m=c.month,let d=c.day {
                                if c.hour != nil,let date=c.date {
                                    let local=Calendar(identifier:.gregorian).dateComponents(in:.current,from:date)
                                    day=String(format:"%04d-%02d-%02d",local.year ?? y,local.month ?? m,local.day ?? d)
                                    time=String(format:"%02d:%02d",local.hour ?? 0,local.minute ?? 0)
                                }else{
                                    day=String(format:"%04d-%02d-%02d",y,m,d)
                                    if let hour=c.hour{time=String(format:"%02d:%02d",hour,c.minute ?? 0)}
                                }
                            }
                            return ["id":r.calendarItemIdentifier,"title":r.title ?? "未命名提醒","list":r.calendar.title,"notes":r.notes ?? "","due":day,"time":time]
                        }
                        reply(rows,nil)
                    }
                }
            }
        }
        if #available(macOS 14.0,*){calendar.requestFullAccessToReminders(completion:fetch)}
        else{calendar.requestAccess(to:.reminder,completion:fetch)}
    }
}
