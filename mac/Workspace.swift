import AppKit
import WebKit
import Carbon.HIToolbox

final class Divider: NSView {
    var adjust:((CGFloat)->Void)?
    override func resetCursorRects(){addCursorRect(bounds,cursor:.resizeLeftRight)}
    override func mouseDragged(with event:NSEvent){adjust?(event.locationInWindow.x)}
    override func draw(_ dirtyRect:NSRect){
        NSColor.separatorColor.set()
        NSRect(x:bounds.width/2,y:0,width:1,height:bounds.height).fill()
    }
}
final class CapturePanel:NSPanel {
    override var canBecomeKey:Bool {true}
}
final class Pane {
    let view:WKWebView
    let kind:String
    var id:String
    var host:NSWindow?
    var closing=false
    init(_ view:WKWebView,_ kind:String,_ id:String){self.view=view;self.kind=kind;self.id=id}
}

final class HotKey {
    var ref:EventHotKeyRef?
    var handler:EventHandlerRef?
    var fire:(()->Void)?
    static let keys:[String:(Int,Int)]=[
        "⌥⌘N":(kVK_ANSI_N,optionKey|cmdKey),"⇧⌘空格":(kVK_Space,shiftKey|cmdKey),
        "⌃⌥N":(kVK_ANSI_N,controlKey|optionKey),"⌥⌘J":(kVK_ANSI_J,optionKey|cmdKey),"⌃⌥J":(kVK_ANSI_J,controlKey|optionKey),"⇧⌥⌘J":(kVK_ANSI_J,shiftKey|optionKey|cmdKey)]
    let signature:OSType
    init(signature:OSType=0x464F4C49){
        self.signature=signature
        var event=EventTypeSpec(eventClass:OSType(kEventClassKeyboard),eventKind:UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(),{_,event,ptr in
            guard let ptr=ptr,let event=event else{return OSStatus(eventNotHandledErr)}
            var identifier=EventHotKeyID()
            GetEventParameter(event,EventParamName(kEventParamDirectObject),EventParamType(typeEventHotKeyID),nil,MemoryLayout<EventHotKeyID>.size,nil,&identifier)
            let owner=Unmanaged<HotKey>.fromOpaque(ptr).takeUnretainedValue()
            guard identifier.signature==owner.signature else{return OSStatus(eventNotHandledErr)}
            owner.fire?()
            return noErr
        },1,&event,Unmanaged.passUnretained(self).toOpaque(),&handler)
    }
    func bind(_ key:String)throws {
        if key=="关闭" {if let ref=ref{UnregisterEventHotKey(ref)};ref=nil;return}
        guard let (code,mods)=Self.keys[key] else{throw StorageError("请选择快捷键。")}
        var next:EventHotKeyRef?
        let result=RegisterEventHotKey(UInt32(code),UInt32(mods),EventHotKeyID(signature:signature,id:UInt32(code)),GetApplicationEventTarget(),0,&next)
        guard result==noErr else{throw StorageError("快捷键被占用，请在设置中换一组。")}
        if let ref=ref{UnregisterEventHotKey(ref)}
        ref=next
    }
    deinit {if let ref=ref{UnregisterEventHotKey(ref)};if let handler=handler{RemoveEventHandler(handler)}}
}

extension FolioApp {
    var split:Pane? {panes.first{$0.kind=="split"}}
    var quick:Pane? {panes.first{$0.kind=="quick" && $0.id==""}}
    func installCapture(){
        guard !testing else{return}
        let hot=HotKey()
        hot.fire={ [weak self] in self?.toggleQuick() }
        hotkey=hot
        do {try hot.bind(hotkeyName)}catch{hotkeyName="关闭"}
        let tasks=HotKey(signature:0x4654534B)
        tasks.fire={ [weak self] in self?.toggleQuick(task:true) }
        taskHotkey=tasks
        do{try tasks.bind(taskHotkeyName)}catch{
            if taskHotkeyName=="⌥⌘J", (try? tasks.bind("⌃⌥J")) != nil {taskHotkeyName="⌃⌥J"}
            else{taskHotkeyName="关闭"}
        }
        let status=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
        status.button?.image=NSImage(systemSymbolName:"square.and.pencil",accessibilityDescription:"折页")
        let menu=NSMenu()
        for (name,key) in [("快速记录","quick"),("新建任务","quickTask"),("打开折页","show"),("收件箱","inbox"),("设置…","settings")] {
            let item=menu.addItem(withTitle:name,action:#selector(trayAction(_:)),keyEquivalent:"")
            item.target=self;item.representedObject=key
        }
        menu.addItem(.separator())
        menu.addItem(withTitle:"退出折页",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"")
        status.menu=menu;tray=status
    }
    @objc func trayAction(_ sender:NSMenuItem){
        guard let key=sender.representedObject as? String else{return}
        if key=="quick" || key=="quickTask"{toggleQuick(task:key=="quickTask");return}
        showMain()
        if key != "show"{web.evaluateJavaScript("window.doCommand?.('\(key)')")}
    }
    func showMain(){
        window.deminiaturize(nil)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }
    func toggleQuick(task:Bool=false){
        guard ready else{return}
        let id=task ? "task":""
        if let pane=panes.first(where:{$0.kind=="quick" && $0.id==id}),let panel=pane.host {
            if panel.isVisible && panel.isKeyWindow{panel.orderOut(nil);return}
            panel.makeKeyAndOrderFront(nil)
            panel.makeFirstResponder(pane.view)
            pane.view.evaluateJavaScript("window.activateCapture?.()")
        }else{openPane("quick",id:id)}
    }
    func layoutSplit(){
        guard let web=web,let area=window?.contentView?.bounds else{return}
        guard let split=split else{web.frame=area;return}
        let x=round(min(area.width-355,max(410,area.width*ratio)))
        web.frame=NSRect(x:0,y:0,width:x,height:area.height)
        split.view.frame=NSRect(x:x+1,y:0,width:area.width-x-1,height:area.height)
        separator.frame=NSRect(x:x-3,y:0,width:7,height:area.height)
    }
    func openPane(_ kind:String,id:String){
        if kind=="split",let current=split {
            current.view.callAsyncJavaScript("return await window.switchPage(target)",arguments:["target":id],in:nil,in:.page){_ in}
            return
        }
        if kind=="window",let existing=panes.first(where:{$0.kind=="window" && $0.id==id}){
            existing.host?.makeKeyAndOrderFront(nil);return
        }
        let config=WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"folio")
        config.setURLSchemeHandler(store,forURLScheme:"folio-image")
        let info=try! JSONSerialization.data(withJSONObject:["kind":kind,"id":id])
        config.userContentController.addUserScript(WKUserScript(source:"window.pane="+String(decoding:info,as:UTF8.self),injectionTime:.atDocumentStart,forMainFrameOnly:true))
        let view=WKWebView(frame:.zero,configuration:config)
        view.uiDelegate=self;view.navigationDelegate=self
        let pane=Pane(view,kind,id)
        panes.append(pane)
        if kind=="split" {
            window.contentView?.addSubview(view)
            window.contentView?.addSubview(separator)
            separator.adjust={ [weak self] x in
                guard let self=self else{return}
                self.ratio=x/self.window.frame.width;self.layoutSplit()
            }
            layoutSplit()
        } else {
            let panel:NSWindow
            if kind=="quick" {
                let p=CapturePanel(contentRect:NSRect(x:0,y:0,width:610,height:368),styleMask:[.titled,.fullSizeContentView,.nonactivatingPanel],backing:.buffered,defer:false)
                p.titleVisibility = .hidden;p.titlebarAppearsTransparent=true;p.isMovableByWindowBackground=true
                p.collectionBehavior=[.moveToActiveSpace,.fullScreenAuxiliary]
                p.level = .floating;p.hidesOnDeactivate=false;p.becomesKeyOnlyIfNeeded=false
                panel=p
            }else{
                panel=NSWindow(contentRect:NSRect(x:0,y:0,width:740,height:740),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
                panel.minSize=NSSize(width:410,height:390)
            }
            panel.title=kind=="quick" ? "快速记录":"折页"
            panel.isReleasedWhenClosed=false;panel.delegate=self
            pane.host=panel
            view.frame=panel.contentView!.bounds
            view.autoresizingMask=[.width,.height]
            panel.contentView?.addSubview(view)
            panel.center()
            if testing{panel.orderBack(nil)}else{panel.makeKeyAndOrderFront(nil)}
            panel.makeFirstResponder(view)
        }
        let index=Bundle.main.resourceURL!.appendingPathComponent("web/index.html")
        view.loadFileURL(index,allowingReadAccessTo:index.deletingLastPathComponent())
    }
    func closePane(_ pane:Pane){
        if pane.kind=="quick"{pane.host?.orderOut(nil);return}
        guard !pane.closing else{return}
        pane.closing=true
        pane.view.callAsyncJavaScript("return await (window.flushPane?.() ?? true)",arguments:[:],in:nil,in:.page) { [self] result in
            guard case .success(let ok)=result,ok as? Bool==true else{pane.closing=false;NSSound.beep();return}
            pane.view.configuration.userContentController.removeScriptMessageHandler(forName:"folio",contentWorld:.page)
            pane.view.removeFromSuperview()
            pane.host?.close()
            panes.removeAll{$0===pane}
            if pane.kind=="split" {
                separator.removeFromSuperview();layoutSplit()
                web.evaluateJavaScript("window.splitEnded?.()")
            }
        }
    }
    func windowShouldClose(_ sender:NSWindow)->Bool {
        if let pane=panes.first(where:{$0.host===sender}),!pane.closing {closePane(pane);return false}
        return true
    }
    func windowWillClose(_ note:Notification){
        if let closed=note.object as? NSWindow{previews.removeAll{$0===closed}}
    }
    func flushPanes(_ index:Int=0,_ finish:@escaping (Bool)->Void){
        guard index<panes.count else{finish(true);return}
        panes[index].view.callAsyncJavaScript("return await (window.flushPane?.() ?? true)",arguments:[:],in:nil,in:.page) { result in
            if case .success(let ok)=result,ok as? Bool==true {self.flushPanes(index+1,finish)}
            else{finish(false)}
        }
    }
    func route(_ action:String,raw:String,obj:[String:Any],source:WKWebView,reply:@escaping Response)throws {
        let pane=panes.first{$0.view===source}
        switch action {
        case "quick":toggleQuick()
        case "quickTask":toggleQuick(task:true)
        case "taskHotkey":
            if !raw.isEmpty && raw != taskHotkeyName && !testing{
                try taskHotkey?.bind(raw);taskHotkeyName=raw;UserDefaults.standard.set(raw,forKey:"taskHotkey")
            }
            reply(taskHotkeyName,nil);return
        case "hotkey":
            if !raw.isEmpty && raw != hotkeyName && !testing{
                try hotkey?.bind(raw);hotkeyName=raw;UserDefaults.standard.set(raw,forKey:"hotkey")
            }
            reply(hotkeyName,nil);return
        case "pane":
            guard let kind=obj["kind"] as? String,["split","window"].contains(kind),source===web || (kind=="window" && pane?.kind=="split") else{throw StorageError("窗口无效")}
            openPane(kind,id:raw)
        case "closePane":
            if let pane=pane{closePane(pane)}else if let split=split{closePane(split)}
        case "pin":
            guard let host=pane?.host else{throw StorageError("请在独立窗口中操作")}
            host.level=host.level == .floating ? .normal:.floating
            reply(host.level == .floating,nil);return
        case "paneTitle":
            pane?.host?.title=raw
            if let id=obj["id"] as? String {pane?.id=id}
        case "owner":
            guard pane != nil else{throw StorageError("未知窗口")}
            web.callAsyncJavaScript("return await window.owner(JSON.parse(request))",arguments:["request":raw],in:nil,in:.page){ result in
                switch result {
                case .success(let value):reply(value,nil)
                case .failure(let err):reply(nil,err.localizedDescription)
                }
            };return
        case "announce":
            for p in panes where p.kind != "quick" {
                p.view.callAsyncJavaScript("window.consume?.(JSON.parse(data))",arguments:["data":raw],in:nil,in:.page){_ in}
            }
        case "showMain":showMain()
        case "hasPanes":reply(!panes.filter{$0.kind != "quick"}.isEmpty,nil);return
        default: throw StorageError("不支持的窗口操作")
        }
        reply(true,nil)
    }
}
