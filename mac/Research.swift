import AppKit
import PDFKit
import Vision
import WebKit

final class Reader:NSObject,NSWindowDelegate {
    let pdf=PDFView()
    let panel=NSWindow(contentRect:NSRect(x:0,y:0,width:910,height:800),styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
    let search=NSSearchField()
    let status=NSTextField(labelWithString:"")
    unowned let owner:Research
    let link:String
    let id:String
    let name:String
    let doc:PDFDocument
    var marks:[Fields]
    init(_ hub:Research,_ url:URL,_ src:String,_ obj:Fields)throws{
        guard let loaded=PDFDocument(url:url),!loaded.isLocked,loaded.pageCount>0 else{throw StorageError("无法读取该 PDF，请确认文件完整且未锁定。")}
        owner=hub;link=src;id=obj["id"] as? String ?? "";name=obj["name"] as? String ?? "PDF"
        doc=loaded;marks=obj["marks"] as? [Fields] ?? []
        super.init()
        panel.title=name;panel.delegate=self;panel.isReleasedWhenClosed=false;panel.minSize=NSSize(width:765,height:390)
        let root=panel.contentView!
        pdf.document=doc;pdf.autoScales=true;pdf.displayMode = .singlePageContinuous
        let items=NSStackView()
        items.spacing=7
        func button(_ label:String,_ action:Selector){items.addArrangedSubview(NSButton(title:label,target:self,action:action))}
        button("上一页",#selector(back));button("下一页",#selector(next))
        search.placeholderString="搜索 PDF";search.target=self;search.action=#selector(find)
        items.addArrangedSubview(search);search.widthAnchor.constraint(equalToConstant:148).isActive=true
        button("高亮",#selector(highlight));button("添加批注",#selector(comment));button("摘录至笔记",#selector(quote));button("返回笔记",#selector(jump))
        for view in [items,pdf,status] as [NSView]{root.addSubview(view);view.translatesAutoresizingMaskIntoConstraints=false}
        NSLayoutConstraint.activate([items.leadingAnchor.constraint(equalTo:root.leadingAnchor,constant:10),items.topAnchor.constraint(equalTo:root.topAnchor,constant:10),pdf.topAnchor.constraint(equalTo:items.bottomAnchor,constant:10),pdf.leadingAnchor.constraint(equalTo:root.leadingAnchor),pdf.trailingAnchor.constraint(equalTo:root.trailingAnchor),pdf.bottomAnchor.constraint(equalTo:status.topAnchor,constant:-5),status.bottomAnchor.constraint(equalTo:root.bottomAnchor,constant:-5),status.leadingAnchor.constraint(equalTo:root.leadingAnchor,constant:15),status.trailingAnchor.constraint(equalTo:root.trailingAnchor,constant:-15)])
        status.stringValue="选中文字后可高亮、添加批注或摘录。双击批注可查看详情。"
        marks.forEach(draw)
        if let p=obj["page"] as? Int,let page=doc.page(at:max(0,p-1)){pdf.go(to:page)}
        panel.center()
        if !testing{panel.makeKeyAndOrderFront(nil)}
    }
    func draw(_ m:Fields){
        guard let number=m["page"] as? Int,let page=doc.page(at:number-1),let parts=m["boxes"] as? [[Double]] else{return}
        for box in parts where box.count==4{
            let rect=CGRect(x:box[0],y:box[1],width:box[2],height:box[3])
            let mark=PDFAnnotation(bounds:rect,forType:.highlight,withProperties:nil)
            mark.color=NSColor.systemYellow.withAlphaComponent(0.52);mark.contents=m["comment"] as? String
            page.addAnnotation(mark)
        }
        if let c=m["comment"] as? String,!c.isEmpty,let a=parts.first,a.count==4{
            let sticky=PDFAnnotation(bounds:CGRect(x:max(0,a[0]-22),y:a[1],width:19,height:19),forType:.text,withProperties:nil)
            sticky.contents=c;page.addAnnotation(sticky)
        }
    }
    @objc func back(){pdf.goToPreviousPage(nil)}
    @objc func next(){pdf.goToNextPage(nil)}
    @objc func find(){
        guard !search.stringValue.isEmpty else{return}
        let found=doc.findString(search.stringValue,fromSelection:pdf.currentSelection,withOptions:.caseInsensitive) ?? doc.findString(search.stringValue,fromSelection:nil,withOptions:.caseInsensitive)
        if let match=found{pdf.setCurrentSelection(match,animate:true);pdf.go(to:match)}else{status.stringValue="未找到匹配文字"}
    }
    @objc func highlight(){record("",false)}
    @objc func quote(){record("",true)}
    @objc func comment(){
        guard pdf.currentSelection?.string?.isEmpty==false else{status.stringValue="请先选择一段文字。";return}
        let dialog=NSAlert();dialog.messageText="给选中文字添加批注"
        let input=NSTextField(frame:NSRect(x:0,y:0,width:310,height:30))
        dialog.accessoryView=input;dialog.addButton(withTitle:"保存并摘录");dialog.addButton(withTitle:"取消");dialog.window.initialFirstResponder=input
        if dialog.runModal() == .alertFirstButtonReturn{record(input.stringValue,true)}
    }
    @objc func jump(){
        owner.host.showMain()
        owner.host.web.callAsyncJavaScript("window.jumpTo(id)",arguments:["id":id],in:nil,in:.page){_ in}
    }
    func record(_ comment:String,_ insert:Bool){
        guard let selection=pdf.currentSelection,let text=selection.string?.precomposedStringWithCompatibilityMapping,!text.isEmpty else{status.stringValue="先选择 PDF 中的文字。";return}
        var values=[Fields]()
        for page in selection.pages{
            let boxes=selection.selectionsByLine().filter{$0.pages.contains(page)}.map{line -> [Double] in
                let rect=line.bounds(for:page);return [rect.minX,rect.minY,rect.width,rect.height]
            }
            if !boxes.isEmpty{values.append(["page":doc.index(for:page)+1,"boxes":boxes,"comment":comment,"text":text])}
        }
        guard !values.isEmpty else{return}
        let args:Fields=["id":id,"src":link,"name":name,"marks":values,"insert":insert]
        owner.host.web.callAsyncJavaScript("return await window.markPDF(info)",arguments:["info":args],in:nil,in:.page){ [weak self] result in
            guard let self=self else{return}
            if case .success(let ok)=result,ok as? Bool==true{
                self.marks+=values
                values.forEach(self.draw);self.pdf.clearSelection()
                self.status.stringValue=insert ? "摘录已保存，点笔记内的页码可以回到原文。":"高亮已保存到折页。"
            }else{self.status.stringValue="没有保存，请确认来源笔记存在。"}
        }
    }
    func windowWillClose(_ note:Notification){owner.readers.removeAll{$0===self}}
}

final class Research:NSObject,URLSessionTaskDelegate,@unchecked Sendable {
    unowned let host:FolioApp
    var readers=[Reader]()
    let worker=DispatchQueue(label:"app.folio.index",qos:.utility)
    lazy var session:URLSession={
        let cfg=URLSessionConfiguration.ephemeral

        cfg.httpCookieStorage=nil;cfg.urlCredentialStorage=nil;cfg.timeoutIntervalForRequest=120
        return URLSession(configuration:cfg,delegate:self,delegateQueue:nil)
    }()
    init(_ app:FolioApp){host=app}
    func urlSession(_ session:URLSession, task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void){completionHandler(nil)}
    func vision(_ image:CGImage)throws->String{
        let request=VNRecognizeTextRequest()
        request.recognitionLevel = .accurate;request.recognitionLanguages=["zh-Hans","en-US","zh-Hant"]
        try VNImageRequestHandler(cgImage:image).perform([request])
        return (request.results ?? []).compactMap{$0.topCandidates(1).first?.string}.joined(separator:"\n")
    }
    func extract(_ source:URL)throws->[String]{
        let cache=host.store.root.appendingPathComponent("SearchCache",isDirectory:true)
        try FileManager.default.createDirectory(at:cache,withIntermediateDirectories:true)
        let file=cache.appendingPathComponent(source.lastPathComponent+".json")
        if let data=try? Data(contentsOf:file),let texts=try? JSONDecoder().decode([String].self,from:data){return texts}
        var rows=[String]()
        switch source.pathExtension.lowercased(){
        case "pdf":
            guard let pdf=PDFDocument(url:source),!pdf.isLocked else{throw StorageError("PDF 已锁定或不可读")}
            for j in 0..<pdf.pageCount{
                let result:String=try autoreleasepool{
                    guard let page=pdf.page(at:j) else{return ""}
                    if let text=page.string,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty{return text}
                    let preview=page.thumbnail(of:NSSize(width:1450,height:1900),for:.mediaBox)
                    if let image=preview.cgImage(forProposedRect:nil,context:nil,hints:nil){return try vision(image)}
                    return ""
                }
                rows.append(result)
            }
        case "png","jpg","jpeg","webp","gif","tiff","heic":
            guard let src=CGImageSourceCreateWithURL(source as CFURL,nil),let img=CGImageSourceCreateThumbnailAtIndex(src,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:3200] as CFDictionary) else{return []}
            rows=[try vision(img)]
        case "txt","md","mdown","markdown","csv","tsv","json","html","xml","log","css","js","swift","py","tex","yaml","yml":
            rows=[try String(contentsOf:source,encoding:.utf8)]
        case "rtf","docx","doc","odt":
            let mode:NSAttributedString.DocumentType=["rtf":.rtf,"docx":.officeOpenXML,"doc":.docFormat,"odt":.openDocument][source.pathExtension.lowercased()]!
            rows=[try NSAttributedString(url:source,options:[.documentType:mode],documentAttributes:nil).string]
        default:return []
        }
        try JSONEncoder().encode(rows).write(to:file,options:.atomic)
        return rows
    }
    func checkPDF(_ id:String,_ reply:@escaping Response)throws{
        guard testing else{throw StorageError("仅供测试")}
        let url=URL(fileURLWithPath:FileManager.default.currentDirectoryPath+"/build/print.pdf")
        let src=try host.store.addFile(Data(contentsOf:url),name:"笔记.pdf")
        let reader=try Reader(self,host.store.resource(src),src,["name":"笔记.pdf","id":id])
        readers.append(reader)
        let first=reader.doc.page(at:0)
        if let selection=first?.selection(for:NSRange(location:0,length:min(8,first?.numberOfCharacters ?? 0))){
            reader.pdf.setCurrentSelection(selection,animate:false)
            reader.record("测试批注",true)
        }
        reply(["pages":reader.doc.pageCount,"text":reader.doc.string ?? "","src":src],nil)
    }
    func handle(_ action:String,_ value:String,_ args:Fields,_ reply:@escaping Response)throws{
        switch action{
        case "pdfReader":
            let reader=try Reader(self,host.store.resource(value),value,args)
            readers.append(reader);reply(true,nil)
        case "examine":
            let source=try host.store.resource(value)
            let q=args["query"] as? String ?? ""
            worker.async{ [self] in
                do{
                    let rows=try extract(source)
                    var hits=[Fields]()
                    if !q.isEmpty{
                        let query=q.precomposedStringWithCompatibilityMapping
                        for (j,raw) in rows.enumerated(){
                            let text=raw.precomposedStringWithCompatibilityMapping
                            if let match=text.range(of:query,options:[.caseInsensitive,.diacriticInsensitive]){
                                let start=text.index(match.lowerBound,offsetBy:-18,limitedBy:text.startIndex) ?? text.startIndex
                                hits.append(["page":j+1,"text":String(text[start...].prefix(130))])
                                if hits.count>=15{break}
                            }
                        }
                    }
                    DispatchQueue.main.async{reply(hits,nil)}
                }catch{DispatchQueue.main.async{reply(nil,error.localizedDescription)}}
            }

        case "clipImage":
            guard let url=URL(string:value),url.scheme=="https",let name=url.host,name.contains("."),url.user==nil,url.password==nil,!name.hasSuffix(".local"),url.port==nil,
                  name.range(of:"^[0-9.]+$",options:.regularExpression)==nil else{throw StorageError("仅支持公开 HTTPS 图片。")}
            session.dataTask(with:url){ [self] data,response,err in
                DispatchQueue.main.async{ [self] in
                    guard let data=data,data.count<15_000_000,let mime=response?.mimeType,["image/png","image/jpeg","image/webp","image/gif"].contains(mime),CGImageSourceCreateWithData(data as CFData,nil) != nil else{reply(nil,"图片未能保存。");return}
                    do{reply(try host.store.addImage("data:"+mime+";base64,"+data.base64EncodedString()),nil)}catch{reply(nil,error.localizedDescription)}
                }
            }.resume()
        default:reply(nil,"未知命令")
        }
    }
}
