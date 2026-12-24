import Foundation
import UserNotifications

// Keep a single writer for this app's requests. Completing a task or editing
// its date during an add must leave only the latest schedule in the OS.
final class AlertQueue {
    private var rows=[Fields]()
    private var running=false
    private var queued=false
    private var replies=[Response]()
    private var refill:Timer?
    private let limit=60
    private var simulated=[String:UNNotificationRequest]()
    var simulatedPermission="allowed"
    private let prefs:UserDefaults
    init(_ prefs:UserDefaults){self.prefs=prefs}
    var dueLog:[String:Double]{prefs.dictionary(forKey:"dueLog") as? [String:Double] ?? [:]}

    // Keep registered times only. No title, body, or expired days. A deadline
    // can already have fired while this app was closed.
    private func record(_ scheduled:[Fields]){
        let previous=dueLog
        let now=Date(),start=Calendar.current.startOfDay(for:now).timeIntervalSince1970*1000
        var next=previous.filter{$0.value>=start && $0.value<=now.timeIntervalSince1970*1000}
        for row in scheduled {
            if let key=row["key"] as? String,let date=row["when"] as? Double{next[key]=date}
        }
        if previous != next {prefs.set(next,forKey:"dueLog")}
    }

    func settings(_ done:@escaping (Fields)->Void) {
        if testing {done(["state":simulatedPermission,"banners":true,"sound":true]);return}
        UNUserNotificationCenter.current().getNotificationSettings{ settings in
            let state:String
            switch settings.authorizationStatus {
            case .notDetermined:state="new"
            case .denied:state="denied"
            case .authorized,.provisional:state="allowed"
            @unknown default:state="denied"
            }
            DispatchQueue.main.async {
                done(["state":state,"banners":settings.alertSetting == .enabled,"sound":settings.soundSetting == .enabled])
            }
        }
    }
    func authorize(_ reply:@escaping Response) {
        if testing {reply(simulatedPermission=="allowed",nil);return}
        UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound]){ok,error in
            DispatchQueue.main.async{reply(ok,error?.localizedDescription)}
        }
    }
    func testNotification(_ reply:@escaping Response) {
        settings { state in
            guard state["state"] as? String=="allowed" else{reply(nil,"请先在系统设置中允许折页通知");return}
            let content=UNMutableNotificationContent()
            content.title="折页 · 测试通知"
            content.body="系统通知已接通。点此查看提醒中心。"
            content.sound = .default
            content.userInfo=["doc":"@reminders","block":"test"]
            let request=UNNotificationRequest(identifier:"folio-test",content:content,
                trigger:UNTimeIntervalNotificationTrigger(timeInterval:3,repeats:false))
            if testing {self.simulated[request.identifier]=request;reply(true,nil);return}
            UNUserNotificationCenter.current().add(request){error in
                DispatchQueue.main.async{reply(error==nil,error?.localizedDescription)}
            }
        }
    }
    private func makeRequest(_ row:Fields)->UNNotificationRequest? {
        guard let when=row["when"] as? Double,let doc=row["doc"] as? String,let block=row["block"] as? String,
              let text=row["text"] as? String,when.isFinite,when/1000>Date().timeIntervalSince1970 else{return nil}
        let content=UNMutableNotificationContent()
        let kind=row["kind"] as? String ?? "提醒"
        content.title="折页 · "+kind
        content.body=String(text.prefix(300))
        content.sound = .default
        content.userInfo=["doc":doc,"block":block,"when":String(Int64(when))]
        content.categoryIdentifier=row["task"] as? Bool == true ? "folio.task":"folio.reminder"
        let parts=Calendar.current.dateComponents([.year,.month,.day,.hour,.minute,.second],from:Date(timeIntervalSince1970:when/1000))
        let trigger=UNCalendarNotificationTrigger(dateMatching:parts,repeats:false)
        return UNNotificationRequest(identifier:"task-\(doc.utf8.count):\(doc):\(block)",content:content,trigger:trigger)
    }
    func replace(_ input:[Fields],_ reply:@escaping Response) {
        rows=input
        replies.append(reply)
        sync()
    }
    private func sync(){
        if running {queued=true;return}
        running=true
        refill?.invalidate();refill=nil
        settings{ [self] state in
            let allowed=state["state"] as? String=="allowed"
            let future=allowed ? rows.filter{($0["when"] as? Double ?? 0)/1000>Date().timeIntervalSince1970} : []
            let scheduled=Array(future.prefix(limit))
            let wanted=scheduled.compactMap(makeRequest)
            if future.count>limit,let first=future.first?["when"] as? Double{
                refill=Timer.scheduledTimer(withTimeInterval:max(1,first/1000-Date().timeIntervalSince1970+1),repeats:false){[weak self] _ in self?.sync()}
            }
            if testing {reconcile(Array(simulated.values),wanted,allowed,scheduled);return}
            UNUserNotificationCenter.current().getPendingNotificationRequests{pending in
                DispatchQueue.main.async{self.reconcile(pending,wanted,allowed,scheduled)}
            }
        }
    }
    private func reconcile(_ pending:[UNNotificationRequest],_ wanted:[UNNotificationRequest],_ allowed:Bool,_ scheduled:[Fields]){
        let target=Set(wanted.map{$0.identifier})
        let obsolete=pending.map{$0.identifier}.filter{$0.hasPrefix("task-") && !target.contains($0)}
        let updates=wanted.filter{new in
            guard let old=pending.first(where:{$0.identifier==new.identifier}) else{return true}
            return old.content.categoryIdentifier != new.content.categoryIdentifier || old.content.title != new.content.title || old.content.body != new.content.body ||
                (old.trigger as? UNCalendarNotificationTrigger)?.dateComponents != (new.trigger as? UNCalendarNotificationTrigger)?.dateComponents
        }
        func finish(_ error:String?) {
            if error==nil {record(scheduled)}
            running=false
            if queued {queued=false;sync();return}
            let callbacks=replies
            replies.removeAll()
            for reply in callbacks{reply(["count":target.count,"allowed":allowed,"dueLog":dueLog],error)}
        }
        if testing {
            for id in obsolete{simulated[id]=nil}
            for item in updates{simulated[item.identifier]=item}
            finish(nil);return
        }
        let center=UNUserNotificationCenter.current()
        if !obsolete.isEmpty {center.removePendingNotificationRequests(withIdentifiers:obsolete)}
        let group=DispatchGroup()
        var failure:String?
        for item in updates {
            group.enter()
            center.add(item){error in
                DispatchQueue.main.async{if let error{failure=error.localizedDescription};group.leave()}
            }
        }
        group.notify(queue:.main){finish(failure)}
    }
    func testRows()->[Fields] {
        guard testing else{return []}
        return simulated.values.map{r in
            let trigger=r.trigger as? UNCalendarNotificationTrigger
            return ["id":r.identifier,"title":r.content.title,"text":r.content.body,"info":r.content.userInfo,"category":r.content.categoryIdentifier,
                    "when":(trigger?.nextTriggerDate()?.timeIntervalSince1970 ?? 0)*1000,"sound":r.content.sound != nil]
        }
    }
}
