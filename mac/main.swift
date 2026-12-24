import AppKit
import PDFKit
import WebKit
import UniformTypeIdentifiers

let testing = CommandLine.arguments.contains("--self-test")

// Always remove only the paths allocated by this run. The test can change its
// selected folder, so never use a persisted path or the current folder here.
private struct TestSession {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("FolioUITest-" + UUID().uuidString, isDirectory:true)
    let suite = "app.folio.test." + UUID().uuidString
    func cleanUp() {
        UserDefaults.standard.removePersistentDomain(forName:suite)
        if FileManager.default.fileExists(atPath:root.path) {
            do { try FileManager.default.removeItem(at:root) }
            catch { print("Test cleanup failed:", error.localizedDescription) }
        }
    }
}
private let testSession = testing ? TestSession() : nil
if testing { atexit { testSession?.cleanUp() } }

final class DragBar: NSView {
    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 { window?.zoom(nil) }
        else { window?.performDrag(with:event) }
    }
}

final class FolioApp: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    let store = Storage(test:testing, directory:testSession?.root.appendingPathComponent("Local"))
    private var testCopied = ""
    lazy var portable=Portable(store,defaultFolder:testSession?.root.appendingPathComponent("Portable-Test",isDirectory:true))
    lazy var localPrefs=testSession.map { UserDefaults(suiteName:$0.suite)! } ?? .standard
    lazy var extra=Extras(self)

    lazy var research=Research(self)
    var pendingClip:String?
    var pendingActions=[String]()
    var batch:ExportSession?
    var testBatch=Fields()
    var testExports=Set<String>()
    var openingFolder:(URL,String)?
    lazy var folderBackup = FolderBackup(store:store,preferences:testSession.map { UserDefaults(suiteName:$0.suite)! } ?? .standard)
    var window: NSWindow!
    var web: WKWebView!
    var panes=[Pane]()
    var previews=[NSWindow]()
    var ratio:CGFloat=0.53
    let separator=Divider()
    var taskHotkey:HotKey?
    var taskHotkeyName=UserDefaults.standard.string(forKey:"taskHotkey") ?? "⌥⌘J"
    var hotkey:HotKey?
    var hotkeyName=UserDefaults.standard.string(forKey:"hotkey") ?? "⌥⌘N"
    var tray:NSStatusItem?
    private var bars = [DragBar]()
    var ready = false
    private var terminating = false
    private var verifyingReload = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        extra.install()
        setupMenu()
        installCapture()
        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width:1350,height:900)
        let size = NSSize(width:testing ? 1240 : min(1320,screen.width*0.9), height:testing ? 840 : min(930,screen.height*0.91))
        window = NSWindow(contentRect:NSRect(origin:.zero,size:size), styleMask:[.titled,.closable,.resizable,.miniaturizable,.fullSizeContentView],backing:.buffered,defer:false)
        window.minSize = NSSize(width:780,height:510)
        window.title = "折页"
        window.isReleasedWhenClosed = false
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        window.delegate = self
        window.center()
        if !testing { window.setFrameAutosaveName("FolioMain") }
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"folio")
        config.setURLSchemeHandler(store, forURLScheme:"folio-image")
        config.preferences.isTextInteractionEnabled = true
        let view = window.contentView!
        web = WKWebView(frame:view.bounds,configuration:config)
        web.autoresizingMask = [.width,.height]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsMagnification = false
        web.underPageBackgroundColor = .windowBackgroundColor
        view.addSubview(web)
        let index = Bundle.main.resourceURL!.appendingPathComponent("web/index.html")
        web.loadFileURL(index,allowingReadAccessTo:index.deletingLastPathComponent())
        if testing {
            if CommandLine.arguments.contains("--measure-frames") {
                window.makeKeyAndOrderFront(nil)
                NSApp.activate(ignoringOtherApps:true)
                window.orderFrontRegardless()
            } else { window.orderBack(nil) }
            DispatchQueue.main.asyncAfter(deadline:.now()+75) { print("WKWebView test timed out"); exit(2) }
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps:true)
        }
        placeLights()
    }
    func placeLights() {
        guard let close = window?.standardWindowButton(.closeButton),
              let group = close.superview, let bar = group.superview, let frameView = bar.superview,
              !window.styleMask.contains(.fullScreen) else { return }
        var frame = bar.frame
        frame.size.height = 52
        frame.origin.y = frameView.bounds.height - frame.height
        bar.frame = frame
        group.frame.size.height = 52
        for (i,kind) in [NSWindow.ButtonType.closeButton,.miniaturizeButton,.zoomButton].enumerated() {
            guard let light = window.standardWindowButton(kind) else { continue }
            light.setFrameOrigin(NSPoint(x:18+CGFloat(i)*20, y:round((52-light.frame.height)/2)))
        }
    }
    func windowDidResize(_ notification: Notification) { placeLights();layoutSplit() }
    func windowDidExitFullScreen(_ notification: Notification) { placeLights() }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool) -> Bool {
        if !window.isVisible { showMain() }
        return true
    }
    func applicationDidBecomeActive(_ notification:Notification) {
        if ready && !testing {extra.resume()}
    }
    func applicationWillTerminate(_ notification:Notification){batch=nil}
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { false }
    func applicationShouldTerminate(_ sender:NSApplication) -> NSApplication.TerminateReply {
        if !ready || testing || terminating { return .terminateNow }
        terminating = true
        flushPanes { [self] success in
        guard success else{terminating=false;sender.reply(toApplicationShouldTerminate:false);return}
        web.callAsyncJavaScript("return await window.prepareQuit()", arguments:[:], in:nil, in:.page) { [weak self] result in
            if case .success(let ok) = result, ok as? Bool == true { sender.reply(toApplicationShouldTerminate:true); return }
            let alert = NSAlert()
            alert.messageText = "笔记还没有成功保存"
            alert.informativeText = "继续编辑可以导出备份，直接退出会丢失尚未保存的改动。"
            alert.addButton(withTitle:"继续编辑")
            alert.addButton(withTitle:"直接退出")
            let quit = alert.runModal() == .alertSecondButtonReturn
            self?.terminating = false
            if !quit { self?.window.makeKeyAndOrderFront(nil) }
            sender.reply(toApplicationShouldTerminate:quit)
        }
        }
        return .terminateLater
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        let same = action.request.url?.standardizedFileURL == Bundle.main.resourceURL?.appendingPathComponent("web/index.html").standardizedFileURL
        decisionHandler(same && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView) {
        if webView===web {ready = false;batch=nil}
        webView.reload()
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        if !parameters.allowsMultipleSelection {panel.allowedContentTypes = [.jpeg,.png,.gif,.webP]}
        panel.beginSheetModal(for:webView.window ?? window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    @objc func forward(_ item:NSMenuItem) {
        if let command = item.representedObject as? String {
            if command=="quick" || command=="quickTask"{toggleQuick(task:command=="quickTask");return}
            if let pane=panes.first(where:{($0.host != nil && $0.host===NSApp.keyWindow) || ($0.kind=="split" && window.isKeyWindow && (window.firstResponder as? NSView)?.isDescendant(of:$0.view)==true)}){
                if command=="closeTab"{closePane(pane);return}
                if ["bold","italic","underline","link","find","save","search","undo","redo","attach","web","blocklink"].contains(command) {
                    pane.view.evaluateJavaScript("window.paneCommand?.('\(command)')");return
                }
            }
            if command=="closeTab",let panel=NSApp.keyWindow,panel !== window {panel.performClose(nil);return}
            if !window.isVisible {showMain()}
            web.evaluateJavaScript("window.doCommand?.('\(command)')")
        }
    }
    func setupMenu() {
        let main = NSMenu()
        func menu(_ title:String) -> NSMenu {
            let root = main.addItem(withTitle:title,action:nil,keyEquivalent:"")
            let submenu = NSMenu(title:title)
            root.submenu = submenu
            return submenu
        }
        func add(_ menu:NSMenu,_ name:String,_ key:String,_ command:String,shift:Bool=false) {
            let i = menu.addItem(withTitle:name,action:#selector(forward(_:)),keyEquivalent:key)
            i.representedObject = command
            i.target = self
            if shift { i.keyEquivalentModifierMask = [.command,.shift] }
        }
        let app = menu("折页")
        app.addItem(withTitle:"关于折页",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        add(app,"设置…",",","settings")
        app.addItem(.separator())
        app.addItem(withTitle:"隐藏折页",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        app.addItem(withTitle:"退出折页",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let file = menu("文件")
        add(file,"新建文档","n","new")
        add(file,"快速记录…","","quick")
        add(file,"快速新建任务…","j","quickTask")
        add(file,"新建标签页","t","newTab")
        add(file,"在独立窗口中打开","","detach")
        add(file,"切换分屏","","split")
        add(file,"添加附件…","","attach")
        add(file,"添加网页收藏…","","web")
        add(file,"引用内容块…","","blocklink")
        add(file,"从模板创建…","t","templates",shift:true)
        add(file,"新建文件夹","n","folder",shift:true)
        add(file,"今天的笔记","d","today",shift:true)
        file.addItem(.separator())
        add(file,"保存","s","save")
        add(file,"历史版本…","","versions")
        add(file,"导入 Markdown 或纯文本…","o","import")
        add(file,"批量导入 Markdown 或 TextBundle…","","bulk")
        add(file,"网页剪藏…","","clip")
        file.addItem(.separator())
        add(file,"导出离线网页…","","html")
        add(file,"按日期导出日记…","","exportDays")
        add(file,"导出 Markdown…","s","export",shift:true)
        add(file,"导出 PNG 长图…","","png")
        add(file,"导出分页 PDF…","p","pdf")
        add(file,"备份与恢复…","","backups")
        file.addItem(.separator())
        add(file,"关闭标签页或窗口","w","closeTab")
        let edit = menu("编辑")
        for (title,sel,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:title,action:NSSelectorFromString(sel),keyEquivalent:key)
        }
        edit.addItem(.separator())
        add(edit,"搜索全部笔记…","k","search")
        add(edit,"在文档中查找…","f","find")
        let format = menu("格式")
        for (title,key,cmd) in [("粗体","b","bold"),("斜体","i","italic"),("下划线","u","underline")] { add(format,title,key,cmd) }
        add(format,"添加链接…","k","link",shift:true)
        let view = menu("显示")
        add(view,"显示或隐藏侧边栏","\\","sidebar")
        add(view,"日历","","calendar")
        add(view,"显示或隐藏大纲","l","outline",shift:true)
        add(view,"聚焦写作","f","focus",shift:true)
        add(view,"打字机模式","","typewriter")
        add(view,"阅读模式","r","reading",shift:true)
        add(view,"返回","[","back")
        add(view,"前进","]","forward")
        let win = menu("窗口")
        win.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
        win.addItem(withTitle:"缩放",action:#selector(NSWindow.performZoom(_:)),keyEquivalent:"")
        NSApp.windowsMenu = win
        NSApp.mainMenu = main
    }

    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler reply:@escaping (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame,let obj = message.body as? [String:Any],let action = obj["action"] as? String else { reply(nil,"无法读取操作"); return }
        let raw = obj["value"] as? String ?? ""
        do {
            guard let source=message.webView else {throw StorageError("窗口已关闭")}
            switch action {
            case "flushPanes":flushPanes{reply($0,nil)}
            case "getDraft","saveDraft":
                guard let capture=panes.first(where:{$0.kind=="quick" && $0.view===source}) else {throw StorageError("请在快速记录中操作。")}
                let file=store.root.appendingPathComponent(capture.id=="task" ? "TaskDraft.json":"QuickDraft.json")
                if action=="getDraft" {
                    reply(FileManager.default.fileExists(atPath:file.path) ? try String(contentsOf:file,encoding:.utf8):"",nil)
                }else{
                    if raw.isEmpty {
                        if FileManager.default.fileExists(atPath:file.path){try FileManager.default.removeItem(at:file)}
                    }else{try Data(raw.utf8).write(to:file,options:.atomic)}
                    reply(true,nil)
                }
            case "copyRef" where testing:
                testCopied=raw
                reply(true,nil)
            case "testCopy" where testing:
                reply(testCopied,nil)
            case "copyRef":
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(raw,forType:.string)
                reply(true,nil)
            case "crop":
                guard let box=obj["rect"] as? [Double], box.count==4 else{throw StorageError("请拖动选择裁剪区域。")}
                reply(try crop(raw,box),nil)
            case "reminders":
                guard source===web else {throw StorageError("请在主窗口导入提醒事项。")}
                extra.readReminders(reply)
            case "quick","hotkey","quickTask","taskHotkey","pane","closePane","owner","announce","showMain","pin","paneTitle","hasPanes":
                try route(action,raw:raw,obj:obj,source:source,reply:reply)
            case "addFile","preview","saveFile","ocr","linkTitle":
                try handleMedia(action,raw,obj["name"] as? String ?? "附件",source.window ?? window,reply:reply)
            case "hideMain": window.performClose(nil);reply(true,nil)
            case "devicePrefs":reply(extra.preferences,nil)
            case "calendarPrefs","setDueTime","testNotification","notificationSettings","notificationPanel","alerts":
                guard source===web else{throw StorageError("请使用主窗口管理通知和日历")}
                try extra.handle(action,raw,obj,reply)
            case "boot":
                let state=try store.load()
                reply(["raw":state.raw,"bootstrap":state.bootstrap,"preferences":extra.preferences],nil)
            case "load": reply(try store.load().raw,nil)
            case "history": reply(try store.library.history(raw),nil)
            case "version": reply(try store.library.version(raw,obj["key"] as? String ?? ""),nil)
            case "checkpoint":
                try store.library.checkpoint(raw,kind:obj["kind"] as? String ?? "手动保存")
                reply(true,nil)
            case "lookup": reply(try store.library.search(raw),nil)
            case "save":
                let replacing=obj["replacing"] as? Bool == true
                let adopting=obj["adopt"] as? Bool==true
                let opening=adopting ? openingFolder:nil
                if adopting{
                    guard replacing,let (dir,stamp)=opening else{throw StorageError("请重新选择资料夹。")}
                    try portable.validateSelection(dir,stamp)
                }
                try store.save(raw,replacing:replacing)
                if let (dir,stamp)=opening {portable.adopt(dir,stamp);openingFolder=nil}
                else if ready{portable.update(patch:replacing ? nil:raw)}
                folderBackup.changed()
                reply(portable.status,nil)
            case "scanFolder":
                guard source===web else{throw StorageError("请在主窗口检查文件夹。")}
                portable.scanChanges(changed:{ [weak self] in
                    self?.web.evaluateJavaScript("window.folioFolderEvent?.()",completionHandler:nil)
                },reply:{result in reply(result,nil)})
            case "compareFolder","mergeFolder","recoveryDir":
                guard source===web else{throw StorageError("请从主窗口处理文件夹冲突。")}
                if action=="recoveryDir"{
                    if !testing{NSWorkspace.shared.open(portable.recoveryDir)}
                    reply(true,nil)
                }else if action=="compareFolder"{reply(try portable.compareFolder(),nil)}
                else {
                    let result=try portable.mergeFolder(token:obj["token"] as? String ?? "",patch:raw)
                    folderBackup.changed()
                    reply(result,nil)
                }
            case "folderStatus": reply(folderBackup.status,nil)
            case "stopBackup": folderBackup.disable();reply(folderBackup.status,nil)
            case "runBackup": folderBackup.run { reply($0,nil) }
            case "pickBackup":
                if testing{
                    let testFolder=store.root.deletingLastPathComponent().appendingPathComponent("AutoBackup-"+UUID().uuidString)
                    try FileManager.default.createDirectory(at:testFolder,withIntermediateDirectories:true)
                    try folderBackup.use(testFolder)
                    folderBackup.run{reply($0,nil)}
                    return
                }
                let panel=NSOpenPanel()
                panel.title="选择自动备份位置"
                panel.prompt="选择"
                panel.message="会将包括最近删除和图片在内的未加密笔记备份保存到此处。请仅选择可信的私人文件夹。"
                panel.canChooseFiles=false;panel.canChooseDirectories=true;panel.canCreateDirectories=true
                panel.beginSheetModal(for:window){ [self] result in
                    guard result == .OK, let folder=panel.url else { reply(folderBackup.status,nil);return }
                    do{
                        let selected=folder.resolvingSymlinksInPath().standardizedFileURL.path
                        let notes=portable.dir.resolvingSymlinksInPath().standardizedFileURL.path
                        guard selected != notes,!selected.hasPrefix(notes+"/") else{
                            throw StorageError("请将自动备份放在笔记文件夹以外的位置。")
                        }
                        try folderBackup.use(folder)
                        folderBackup.run { reply($0,nil) }
                    } catch {reply(nil,error.localizedDescription)}
                }
            case "ready":
                ready = true
                portable.start()

                extra.start()
                deliverActions()
                folderBackup.changed()
                placeLights()
                if testing { runTest() }
                reply(portable.status,nil)
                if let value=pendingClip{pendingClip=nil;deliverClip(value)}
            case "bars":
                if source !== web {reply(true,nil);return}
                for view in bars { view.removeFromSuperview() }
                bars = []
                for rect in obj["rects"] as? [[CGFloat]] ?? [] where rect.count == 2 && rect[1] > 0 && rect[0]+rect[1]<=web.bounds.width+1 {
                    let view = DragBar(frame:NSRect(x:rect[0],y:web.bounds.height-49,width:rect[1],height:48))
                    view.autoresizingMask = [.minYMargin]
                    window.contentView?.addSubview(view)
                    bars.append(view)
                }
                reply(true,nil)
            case "addImage": reply(try store.addImage(raw),nil)
            case "reveal":
                NSWorkspace.shared.activateFileViewerSelecting([store.file])
                reply(true,nil)
            case "url":
                if let url = URL(string:raw), ["https","http","mailto"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
                reply(true,nil)
            case "mathCSS":
                reply(try String(contentsOf:Bundle.main.resourceURL!.appendingPathComponent("web/math.css"),encoding:.utf8),nil)
            case "htmlImage" where raw=="kyoto":
                let image=try Data(contentsOf:Bundle.main.resourceURL!.appendingPathComponent("web/kyoto.png"))
                reply("data:image/png;base64,"+image.base64EncodedString(),nil)
            case "htmlImage":
                guard source===web,raw.hasPrefix("folio-image://local/") else {throw StorageError("图片地址无效。")}
                let file=try store.resource(raw)
                let mime=file.pathExtension=="jpg" ? "jpeg":file.pathExtension
                reply("data:image/"+mime+";base64,"+(try Data(contentsOf:file)).base64EncodedString(),nil)
            case "exportHTML","exportCSV":
                guard source===web else {throw StorageError("请在主窗口导出。")}
                let csv=action=="exportCSV",suffix=csv ? ".csv":".html"
                let bytes=Data(((csv ? "\u{FEFF}":"")+raw).utf8)
                if testing {
                    let url=store.root.appendingPathComponent("test"+suffix)
                    try bytes.write(to:url,options:.atomic)
                    reply(try String(contentsOf:url,encoding:.utf8),nil)
                    return
                }
                let panel=NSSavePanel()
                let name=(obj["name"] as? String ?? "文档").components(separatedBy:CharacterSet(charactersIn:"/:")).joined(separator:"-")
                panel.nameFieldStringValue=String(name.prefix(80))+suffix
                panel.beginSheetModal(for:window){ [weak self] result in
                    guard result == .OK,let url=panel.url,let self=self else {reply(false,nil);return}
                    do {
                        let root=self.store.root.resolvingSymlinksInPath().standardizedFileURL
                        guard !url.deletingLastPathComponent().resolvingSymlinksInPath().appendingPathComponent(url.lastPathComponent).standardizedFileURL.path.hasPrefix(root.path+"/") else {throw StorageError("请将导出的文件保存在资料库目录之外。")}
                        try bytes.write(to:url,options:.atomic)
                        reply(true,nil)
                    }catch{reply(nil,error.localizedDescription)}
                }
            case "export","backup":
                if testing {
                    let url = store.root.appendingPathComponent(action == "export" ? "test.md" : "test.json")
                    try store.export(raw,to:url,backup:action == "backup",password:obj["password"] as? String)
                    reply(true,nil)
                    return
                }
                let panel = NSSavePanel()
                let backup = action == "backup"
                let name = (obj["name"] as? String ?? "文档").components(separatedBy:CharacterSet(charactersIn:"/:")).joined(separator:"-")
                panel.nameFieldStringValue = String(name.prefix(80)) + (backup ? (obj["password"] == nil ? ".json":".folioenc") : ".md")
                panel.beginSheetModal(for:window) { [weak self] result in
                    guard result == .OK, let url = panel.url, let self = self else { reply(false,nil); return }
                    do {
                        guard !url.standardizedFileURL.path.hasPrefix(self.store.root.standardizedFileURL.path+"/") else { throw StorageError("请将导出的文件保存在资料库目录之外。") }
                        try self.store.export(raw,to:url,backup:backup,password:obj["password"] as? String)
                        reply(true,nil)
                    } catch { reply(nil,error.localizedDescription) }
                }
            case "import","restore":
                if testing {
                    let url = store.root.appendingPathComponent(action == "import" ? "test.md" : "test.json")
                    let data = try Data(contentsOf:url)
                    let value = action == "import" ? String(decoding:data,as:UTF8.self) : try store.readBackup(data)
                    reply(["name":"测试","value":value],nil)
                    return
                }
                let panel = NSOpenPanel()
                let restore = action == "restore"
                panel.allowedContentTypes = restore ? [.json] : [.plainText,UTType(filenameExtension:"md") ?? .text]
                panel.beginSheetModal(for:window) { [weak self] result in
                    guard result == .OK, let url = panel.url, let self = self else { reply(false,nil); return }
                    do {
                        let data = try Data(contentsOf:url)
                        let value = restore ? try self.store.readBackup(data) : String(decoding:data,as:UTF8.self)
                        reply(["name":url.deletingPathExtension().lastPathComponent,"value":value,"plain":url.pathExtension.lowercased()=="txt"],nil)
                    } catch { reply(nil,error.localizedDescription) }
                }
            case "error": if testing { print(raw); exit(1) }; reply(true,nil)
            case "testPage" where testing:
                guard let file=PDFDocument(url:store.root.appendingPathComponent("print.pdf")),let first=file.page(at:0) else{throw StorageError("PDF missing")}
                reply(["width":first.bounds(for:.mediaBox).width,"text":first.string ?? "","count":file.pageCount],nil)
            case "testPDF" where testing:
                try research.checkPDF(raw,reply)

            case "testPane" where testing:
                let kind = raw.components(separatedBy:"-")[0]
                guard let pane=panes.first(where:{kind=="task" ? ($0.kind=="quick" && $0.id=="task"):($0.kind==kind && (kind != "quick" || $0.id.isEmpty))}) else {reply(false,nil);return}
                if raw.hasSuffix("-close"){closePane(pane);reply(true,nil);return}
                let script:String
                if raw=="task"{
                    script="""
                    if(!window.activateCapture || !document.querySelector('#capture .switch')?.hidden)return false
                    if(!document.querySelector('#dest option[value="@journal"]') || document.querySelector('#dueLabel').hidden)return false
                    const field=document.querySelector('#draft')
                    field.value='预约周五的用户访谈'
                    field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))
                    return true
                    """
                }else if raw=="quick-draft" {
                    script="""
                    const field=document.querySelector('#draft')
                    if(!field || !window.flushPane)return false
                    field.value='未交的草稿'
                    return await window.flushPane()
                    """
                }else if raw=="quick-reload"{
                    pane.view.reload();reply(true,nil);return
                }else if raw=="quick-check"{
                    script="return document.querySelector('#draft')?.value==='未交的草稿'"
                }else if raw=="quick" {
                    script="""
                    if (!window.activateCapture) return false
                    const q=s=>document.querySelector(s)
                    q('#ctitle').value='快速记录测试'
                    q('#draft').value='今天的灵感\\nhttps://example.com/reading'
                    q('#ctags').value='#读书/书摘'
                    q('#commit').click()
                    return true
                    """
                }else if raw.hasSuffix("-check"){
                    script="return document.querySelector('#title')?.value || ''"
                }else if raw.hasSuffix("-pin"){
                    script="await window.paneCommand('pin');return document.querySelector('[data-cmd=pin]').classList.contains('active')"
                }else{
                    script="""
                    const input=document.querySelector('#title')
                    if(!input || !window.flushPane) return false
                    input.value+=' · 编辑'
                    input.dispatchEvent(new Event('input',{bubbles:true}))
                    return await window.flushPane()
                    """
                }
                pane.view.callAsyncJavaScript(script,arguments:[:],in:nil,in:.page){result in
                    switch result {
                    case .success(let value):reply(value,nil)
                    case .failure(let error):reply(nil,error.localizedDescription)
                    }
                }
            case "capture" where testing && ["studio","templates","versions","selection","quick","split","tabs","left","tags","sets","board","graph","settings","backups","settingsDark","tasks","reading","imported","calendar","navigation","calendarDark","planEmpty","planDates","planAlarm","planDark","tasksDark","tasksNarrow","calNarrow","tasksFew","plannerEmpty","plannerWeek","tasksCompleted","taskDetail","taskTree","taskBatch","taskImport","canvas12","code12","search12","sets12","rem12","daily13","diagram13","find13","tasks13","rules13","notices14","compare14"].contains(raw):
                let target=raw=="quick"  ? quick?.view:raw=="split" ? split?.view:web
                guard let target=target else {reply(false,nil);return}
                target.takeSnapshot(with:nil){ image,_ in
                    if CommandLine.arguments.contains("--keep-previews"),let tiff=image?.tiffRepresentation,let png=NSBitmapImageRep(data:tiff)?.representation(using:.png,properties:[:]){
                        try? png.write(to:URL(fileURLWithPath:FileManager.default.currentDirectoryPath+"/build/"+raw+".png"))
                    }
                    reply(true,nil)
                }
            case "batchReport" where testing: reply(testBatch,nil)
            case "beginBatch","batchFolder","batchMedia","batchPage","endBatch":
                guard source===web else{throw StorageError("请在主窗口导出")}
                try exportBatch(action,raw,obj,reply)
            case "renderDocument":try renderDocument(raw,obj,reply)
            case "examine","pdfReader","clipImage":
                try research.handle(action,raw,obj,reply)

            default: try extra.handle(action,raw,obj,reply)
            }
        } catch { reply(nil,error.localizedDescription) }
    }

    func deliverClip(_ value:String){
        showMain()
        web.callAsyncJavaScript("window.receiveClip(content)",arguments:["content":value],in:nil,in:.page){_ in}
    }
    func deliverActions(){
        guard ready,!pendingActions.isEmpty else{return}
        showMain()
        let actions=pendingActions
        pendingActions.removeAll()
        web.callAsyncJavaScript("window.folioActions(actions)",arguments:["actions":actions],in:nil,in:.page){_ in}
    }
    func application(_ application:NSApplication,open urls:[URL]){
        for url in urls where url.scheme=="folio-notes" && ["open","daily","task"].contains(url.host ?? "") && url.absoluteString.utf8.count<=32768 && pendingActions.count<32{
            pendingActions.append(url.absoluteString)
        }
        deliverActions()
        if let url=urls.first(where:{$0.scheme=="folio-notes" && $0.host=="clip"}){
            let text=URLComponents(url:url,resolvingAgainstBaseURL:false)?.fragment ?? ""
            let value=text.utf8.count<=300000 ? text:""
            if ready{deliverClip(value)}
            else{pendingClip=value}
        }
    }
    func runTest() {
        if verifyingReload {
            web.evaluateJavaScript("""
                document.documentElement.dataset.theme === 'dark' &&
                document.querySelector('#title').value.includes('年') &&
                !!document.querySelector('.docrow.selected, #body .tiptap') &&
                document.querySelectorAll('.tab').length >= 2 &&
                !!document.querySelector('section[data-folder] section[data-folder]')
                """) { result,error in
                guard result as? Bool == true else { print("Reload failed"); exit(1) }
                print("PASS reload from disk")
                exit(0)
            }
            return
        }
        // Use the real WebKit bridge and an isolated data directory.
        let path = Bundle.main.resourceURL!.appendingPathComponent("smoke.js").path
        guard let script = try? String(contentsOfFile:path,encoding:.utf8) else { exit(3) }
        DispatchQueue.main.asyncAfter(deadline:.now()+0.6) { [self] in
            if let root = window.contentView?.superview {
                for x in [25, 110, 212, 274, 734, 1199] {
                    let point = root.convert(NSPoint(x:CGFloat(x),y:web.frame.height-26),from:nil)
                    if let hit = root.hitTest(point) { print("Header at",x,type(of:hit)) }
                }
            }
            web.takeSnapshot(with:nil) { image,error in
                if CommandLine.arguments.contains("--keep-previews"),let tiff = image?.tiffRepresentation,let png = NSBitmapImageRep(data:tiff)?.representation(using:.png,properties:[:]) {
                    try? png.write(to:URL(fileURLWithPath:FileManager.default.currentDirectoryPath+"/build/preview.png"))
                }
                self.web.callAsyncJavaScript(script,arguments:[:],in:nil,in:.page) { result in
                    switch result {
                    case .success(let output):
                        print(output)
                        guard (output as? String)?.hasPrefix("PASS") == true else { exit(1) }
                        self.verifyingReload = true
                        self.web.reload()
                    case .failure(let error): print((error as NSError).userInfo); exit(1)
                    }
                }
            }
        }
    }
}
let app = NSApplication.shared
let delegate = FolioApp()
app.setActivationPolicy(testing ? .accessory : .regular)
app.delegate = delegate
app.run()
