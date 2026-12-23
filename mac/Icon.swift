import AppKit

let input = NSImage(contentsOfFile:"assets/brand.svg")!
let tags = ["icp4","ic11","icp5","ic12","ic07","ic13","ic08","ic14","ic09","ic10"]
func lengthBytes(_ count:Int) -> Data {
    var v = UInt32(count).bigEndian
    return withUnsafeBytes(of:&v) { Data($0) }
}
var payload = Data()
var index = 0
for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let s = points * scale
        let rep = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:s,pixelsHigh:s,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:rep)
        let side = CGFloat(s)
        let shadow = NSShadow()
        shadow.shadowColor = .black.withAlphaComponent(0.24)
        shadow.shadowBlurRadius = side * 0.035
        shadow.shadowOffset = NSSize(width:0,height:-side * 0.018)
        shadow.set()
        input.draw(in:NSRect(x:side*0.08,y:side*0.08,width:side*0.84,height:side*0.84))
        NSGraphicsContext.restoreGraphicsState()
        let path = "build/Folio.iconset/icon_\(points)x\(points)" + (scale == 2 ? "@2x":"") + ".png"
        let png = rep.representation(using:.png,properties:[:])!
        try png.write(to:URL(fileURLWithPath:path))
        payload.append(Data(tags[index].utf8) + lengthBytes(png.count+8) + png)
        index += 1
    }
}
try (Data("icns".utf8) + lengthBytes(payload.count+8) + payload).write(to:URL(fileURLWithPath:"build/Folio.icns"))
