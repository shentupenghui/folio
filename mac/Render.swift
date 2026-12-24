import AppKit
import WebKit
import PDFKit
import CoreText

extension FolioApp {
    func renderDocument(_ kind:String,_ args:Fields,_ reply:@escaping Response)throws {
        guard let width=args["width"] as? Double,let height=args["height"] as? Double,width>=300,width<=2400,height>0,height<180000,
              let cuts=args["cuts"] as? [Double],cuts.first==0,cuts.last==height,["pdf","png"].contains(kind) else{throw StorageError("文档过长或没有可导出的内容。")}
        Task { @MainActor [self] in
            do{
                @MainActor func snapshot(_ top:Double,_ bottom:Double)async throws->CGPDFPage{
                    let config=WKPDFConfiguration()
                    config.rect=CGRect(x:0,y:top,width:width,height:bottom-top)
                    let bytes=try await self.web.pdf(configuration:config)
                    guard let provider=CGDataProvider(data:bytes as CFData),let pdf=CGPDFDocument(provider),let page=pdf.page(at:1) else{throw StorageError("无法获取页面。")}
                    return page
                }
                let out:Data
                if kind=="png"{
                    let page=try await snapshot(0,height)
                    let bounds=page.getBoxRect(.mediaBox)
                    let scale=min(2,32000/height,sqrt(65_000_000/(width*height)))
                    guard scale>=0.55,let bitmap=CGContext(data:nil,width:Int(ceil(width*scale)),height:Int(ceil(height*scale)),bitsPerComponent:8,bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else{throw StorageError("长图超出内存预算，请导出分页 PDF。")}
                    bitmap.scaleBy(x:width*scale/bounds.width,y:height*scale/bounds.height)
                    bitmap.drawPDFPage(page)
                    guard let image=bitmap.makeImage(),let png=NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:]) else{throw StorageError("未能生成长图。")}
                    out=png
                }else{
                    let buffer=NSMutableData()
                    let sizes=["A4":CGSize(width:595.28,height:841.89),"Letter":CGSize(width:612,height:792),"A5":CGSize(width:419.53,height:595.28)]
                    var paper=CGRect(origin:.zero,size:sizes[args["paper"] as? String ?? "A4"] ?? sizes["A4"]!)
                    guard let consumer=CGDataConsumer(data:buffer),let ctx=CGContext(consumer:consumer,mediaBox:&paper,nil) else{throw StorageError("无法写入 PDF。")}
                    let scale=paper.width/width
                    for (index,(start,end)) in zip(cuts,cuts.dropFirst()).enumerated(){
                        guard start>=0,end>start,end<=height else{throw StorageError("分页范围无效。")}
                        let page=try await snapshot(start,end)
                        let bounds=page.getBoxRect(.mediaBox)
                        ctx.beginPDFPage(nil)
                        ctx.saveGState()
                        let top=paper.height-28
                        ctx.clip(to:CGRect(x:0,y:top-(end-start)*scale,width:paper.width,height:(end-start)*scale))
                        ctx.translateBy(x:0,y:top-(end-start)*scale)
                        ctx.scaleBy(x:scale*width/bounds.width,y:scale*(end-start)/bounds.height)
                        ctx.drawPDFPage(page)
                        ctx.restoreGState()
                        if args["numbers"] as? Bool == true{
                            let text=NSAttributedString(string:"\(index+1) / \(cuts.count-1)",attributes:[
                                .font:NSFont.monospacedDigitSystemFont(ofSize:9,weight:.regular),
                                .foregroundColor:NSColor(white:0.35,alpha:1)])
                            let line=CTLineCreateWithAttributedString(text)
                            ctx.textMatrix = .identity
                            ctx.textPosition=CGPoint(x:(paper.width-CTLineGetTypographicBounds(line,nil,nil,nil))/2,y:11)
                            CTLineDraw(line,ctx)
                        }
                        ctx.endPDFPage()
                    }
                    ctx.closePDF();out=buffer as Data
                }
                if let path=args["batchPath"] as? String,!path.isEmpty{
                    guard kind=="pdf",path.hasSuffix(".pdf"),let batch else{throw StorageError("无效的 PDF 导出路径")}
                    try batch.write(out,path);reply(true,nil);return
                }
                if testing{
                    try out.write(to:store.root.appendingPathComponent("print."+kind),options:.atomic)
                    guard CommandLine.arguments.contains("--keep-previews") else{reply(true,nil);return}
                    let first=testExports.insert(kind).inserted
                    try out.write(to:URL(fileURLWithPath:FileManager.default.currentDirectoryPath+"/build/"+(first ? "example":"print")+"."+kind))
                    reply(true,nil);return
                }
                _ = try? await web.evaluateJavaScript("document.body.classList.remove('printing');document.getElementById('print')?.remove()")
                let panel=NSSavePanel()
                panel.allowedContentTypes=kind=="pdf" ? [.pdf]:[.png]
                panel.nameFieldStringValue=String((args["name"] as? String ?? "笔记").replacingOccurrences(of:"/",with:"-").replacingOccurrences(of:":",with:"-").prefix(80))+"."+kind
                panel.beginSheetModal(for:window){ [self] res in
                    guard res == .OK,let url=panel.url else{reply(false,nil);return}
                    do{
                        guard !url.standardizedFileURL.path.hasPrefix(store.root.path+"/") else{throw StorageError("请选择资料库以外的目录。")}
                        try out.write(to:url,options:.atomic);reply(true,nil)
                    }catch{reply(nil,error.localizedDescription)}
                }
            }catch{reply(nil,error.localizedDescription)}
        }
    }
}
