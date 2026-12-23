import AppKit
import Quartz
import Vision
import LinkPresentation

typealias Response = (Any?,String?)->Void

extension FolioApp {
    func crop(_ raw:String,_ box:[Double])throws ->String {
        let url=try store.resource(raw)
        guard let source=CIImage(contentsOf:url,options:[.applyOrientationProperty:true]),
              box.allSatisfy({$0.isFinite && $0>=0 && $0<=1}) else {throw StorageError("无法读取该图片。")}
        let rect=source.extent
        let area=CGRect(x:rect.minX+box[0]*rect.width,y:rect.minY+(1-box[1]-box[3])*rect.height,width:box[2]*rect.width,height:box[3]*rect.height).integral.intersection(rect)
        guard area.width>0,area.height>0,let cg=CIContext().createCGImage(source,from:area),
              let png=NSBitmapImageRep(cgImage:cg).representation(using:.png,properties:[:]) else {throw StorageError("无法裁剪该区域。")}
        return try store.addImage("data:image/png;base64,"+png.base64EncodedString())
    }
    func handleMedia(_ action:String,_ raw:String,_ name:String,_ source:NSWindow,reply:@escaping Response) throws {
        switch action {
        case "addFile":
            guard let data=Data(base64Encoded:raw) else {throw StorageError("附件内容无法读取。")}
            reply(try store.addFile(data,name:name),nil)
        case "preview":
            let url=try store.resource(raw)
            let panel=NSWindow(contentRect:NSRect(x:0,y:0,width:780,height:650),styleMask:[.titled,.closable,.resizable],backing:.buffered,defer:false)
            let preview=QLPreviewView(frame:panel.contentView!.bounds,style:.normal)!
            preview.autostarts=true
            preview.previewItem=url as NSURL
            panel.contentView=preview
            panel.title=name
            panel.isReleasedWhenClosed=false
            panel.delegate=self
            panel.center()
            previews.append(panel)
            if !testing {panel.makeKeyAndOrderFront(nil)}
            reply(true,nil)
        case "saveFile":
            let url=try store.resource(raw)
            let panel=NSSavePanel()
            panel.nameFieldStringValue=(name as NSString).lastPathComponent
            panel.beginSheetModal(for:source){ [self] result in
                guard result == .OK,let dest=panel.url else {reply(false,nil);return}
                do {
                    guard !dest.standardizedFileURL.path.hasPrefix(store.root.path+"/") else {throw StorageError("请保存到资料库以外的位置。")}
                    try Data(contentsOf:url).write(to:dest,options:.atomic)
                    reply(true,nil)
                } catch {reply(nil,error.localizedDescription)}
            }
        case "ocr":
            let url=try store.resource(raw)
            DispatchQueue.global(qos:.userInitiated).async {
                do {
                    let request=VNRecognizeTextRequest()
                    request.recognitionLevel = .accurate
                    request.recognitionLanguages=["zh-Hans","en-US","zh-Hant"]
                    request.usesLanguageCorrection=true
                    try VNImageRequestHandler(url:url,options:[:]).perform([request])
                    let text=(request.results ?? []).compactMap{$0.topCandidates(1).first?.string}.joined(separator:"\n")
                    DispatchQueue.main.async {reply(text,nil)}
                }catch{DispatchQueue.main.async {reply(nil,error.localizedDescription)}}
            }
        case "linkTitle":
            guard let url=URL(string:raw),url.scheme=="https",url.host != nil,url.user==nil,url.password==nil else {
                throw StorageError("仅支持读取 HTTPS 链接的标题。")
            }
            let provider=LPMetadataProvider()
            provider.shouldFetchSubresources=false
            provider.timeout=8
            provider.startFetchingMetadata(for:url){ [provider] info,err in
                _ = provider
                DispatchQueue.main.async {reply(info?.title ?? "",err?.localizedDescription)}
            }
        default: throw StorageError("未知的附件操作")
        }
    }
}
