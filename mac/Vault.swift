import Foundation
import CryptoKit
import CommonCrypto
import Security

typealias Fields = [String:Any]
func canonical(_ value:Any)throws -> Data {
    try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes])
}
func digest(_ value:Data)->String {Data(SHA256.hash(data:value)).base64EncodedString()}
func object(_ data:Data)throws ->Fields{
    guard let v=try JSONSerialization.jsonObject(with:data) as? Fields else{throw StorageError("不是折页资料文件。")}
    return v
}
enum Archive {
    private static let magic=Data("FOLIO-AES1\n".utf8)
    static func encrypted(_ bytes:Data)->Bool {bytes.starts(with:magic)}
    static func key(_ password:String,_ salt:Data)throws->SymmetricKey{
        var out=[UInt8](repeating:0,count:32)
        let code=password.utf8CString.withUnsafeBufferPointer { input in
            salt.withUnsafeBytes { saltPtr in
                CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),input.baseAddress,input.count-1,saltPtr.bindMemory(to:UInt8.self).baseAddress,salt.count,CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),600_000,&out,32)
            }
        }
        guard code==kCCSuccess else{throw StorageError("无法生成密钥。")}
        return SymmetricKey(data:out)
    }
    static func seal(_ bytes:Data,password:String)throws->Data {
        guard password.count>=10 else{throw StorageError("备份密码至少需要 10 个字符。")}
        var random=[UInt8](repeating:0,count:16)
        guard SecRandomCopyBytes(kSecRandomDefault,16,&random)==errSecSuccess else{throw StorageError("无法生成随机数。")}
        let salt=Data(random),header=magic+salt
        let box=try AES.GCM.seal(bytes,using:key(password,salt),authenticating:header)
        guard let combined=box.combined else{throw StorageError("无法加密备份。")}
        return header+combined
    }
    static func unseal(_ data:Data,password:String)throws->Data{
        guard encrypted(data) else{return data}
        let offset=magic.count+16
        guard data.count>offset+28 else{throw StorageError("加密文件不完整。")}
        do{
            return try AES.GCM.open(AES.GCM.SealedBox(combined:Data(data.dropFirst(offset))),using:key(password,Data(data[magic.count..<offset])),authenticating:data.prefix(offset))
        }catch{throw StorageError("密码错误或文件已损坏。未更改资料库。")}
    }
    static func wrap(_ fields:Fields)throws->Data{
        var archive=fields
        archive["checksum"]=digest(try canonical(fields))
        return try canonical(archive)
    }
    static func check(_ data:Data)throws->Fields{
        var archive=try object(data)
        if let expected=archive.removeValue(forKey:"checksum") as? String{
            guard digest(try canonical(archive))==expected else{throw StorageError("校验失败，备份文件已被更改。")}
        }else if archive["format"] != nil {throw StorageError("备份缺少校验信息。")}
        return archive
    }
    static func refs(_ raw:String)->Set<String>{
        let re=try! NSRegularExpression(pattern:#"folio-(?:image|file)://local/[A-Za-z0-9-]{36}\.[A-Za-z0-9]{1,12}"#)
        return Set(re.matches(in:raw,range:NSRange(raw.startIndex...,in:raw)).compactMap{Range($0.range,in:raw).map{String(raw[$0])}})
    }
    static func referenced(_ raw:String)throws ->Set<String>{
        referenced(try object(Data(raw.utf8)))
    }
    static func referenced(_ dict:Fields)->Set<String>{
        var links=Set<String>()
        func walk(_ v:Any){
            if let x=v as? Fields{
                for (k,a) in x{
                    if ["src","image","cover","pdf"].contains(k),let link=a as? String,(link.hasPrefix("folio-image:") || link.hasPrefix("folio-file:")) {
                        links.insert(link)
                    }else{walk(a)}
                }
            }else if let arr=v as? [Any]{arr.forEach(walk)}
        }
        walk(dict)
        return links
    }
    static func validate(_ archive:Fields)throws->String{
        guard let raw=archive["workspace"] as? String else{throw StorageError("缺少笔记数据。")}
        let refs=try referenced(raw)
        for link in refs {
            let files=archive[link.hasPrefix("folio-image:") ? "images":"attachments"] as? [String:String]
            guard let name=URL(string:link)?.lastPathComponent,let b64=files?[name],Data(base64Encoded:b64) != nil else{throw StorageError("备份中缺少图片或附件。")}
        }
        return raw
    }
}
