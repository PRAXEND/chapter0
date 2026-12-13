// Bounded interactive SDR compositor. No project access, network references,
// untrusted shader source or export mode. Unsupported inputs exit for CPU replay.
import Foundation
import AVFoundation
import Metal
import CoreImage
import VideoToolbox

struct Request: Decodable {
    let width, height, count, numerator, denominator: Int
    let layers: [Layer]
    let output: String
    let still: Bool
}
struct Pose: Decodable {
    let x, y, opacity, scanGain, scanPhase: Float
}
struct Layer: Decodable {
    let file: String
    let first, width, height, inputWidth, inputHeight: Int
    let brightness, contrast, saturation: Float
    let cover: Bool
    let poses: [Pose]
}
enum Unsupported: Error {
    case request, device, decoder, sample, texture, writer, command, timeout
}

// Sample and grade video-range 4:2:0 planes in their original Y'CbCr domain.
// The two command encoders for a layer use the same viewport and time sample.
let code = """
#include <metal_stdlib>
using namespace metal;
kernel void composite(texture2d<float, access::sample> src [[texture(0)]],
                      texture2d<float, access::read_write> dst [[texture(1)]],
                      constant float *a [[buffer(0)]], uint2 p [[thread_position_in_grid]]){
  if(p.x>=dst.get_width() || p.y>=dst.get_height())return;
  bool luma = a[10] == 0;
  float4 black=luma ? float4(16.0/255) : float4(128.0/255);
  float4 color=a[11]==0 ? black : dst.read(p);
  float2 view=(float2(p)+.5f)*(luma?1.f:2.f)-float2(a[0],a[1]);
  float2 box=float2(a[2],a[3]);
  if(all(view>=0.f)&&all(view<box)){
    float2 uv=(view-box*.5f)/float2(a[4],a[5])+.5f;
    float4 next=black;
    if(all(uv>=0.f)&&all(uv<1.f)){
      constexpr sampler s(coord::normalized,address::clamp_to_edge,filter::linear);
      next=src.sample(s,uv);
    }
    next=saturate((next-.5f)*(luma?a[7]:a[8])+.5f+(luma?a[6]:0.f));
    if(luma && a[12]>0)next*=1.f-a[12]*(1.f+cos((view.y-.5f)*1.570796f-a[13]));
    color=mix(color,next,a[9]);
  }
  dst.write(color,p);
}
"""

final class Source {
    let reader: AVAssetReader
    let track: AVAssetReaderTrackOutput
    let config: Layer
    init(_ layer: Layer,_ r: Request) async throws {
        config=layer
        let file=URL(fileURLWithPath:layer.file)
        let asset=AVURLAsset(url:file,options:[AVURLAssetReferenceRestrictionsKey:0xffff,
                                                AVURLAssetPreferPreciseDurationAndTimingKey:true])
        guard let video=try await asset.loadTracks(withMediaType:.video).first else{throw Unsupported.decoder}
        let (transform,range,formats)=try await video.load(.preferredTransform,.timeRange,.formatDescriptions)
        guard transform.isIdentity,range.start == .zero,formats.count==1,
              let format=formats.first, VTIsHardwareDecodeSupported(CMFormatDescriptionGetMediaSubType(format))
              else {throw Unsupported.decoder}
        reader=try AVAssetReader(asset:asset)
        let start=CMTime(value:Int64(layer.first*r.denominator),timescale:Int32(r.numerator))
        reader.timeRange=CMTimeRange(start:start,duration:CMTime(value:Int64((r.count+1)*r.denominator),timescale:Int32(r.numerator)))
        track=AVAssetReaderTrackOutput(track:video,outputSettings:[
            kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
            kCVPixelBufferMetalCompatibilityKey as String:true,
            kCVPixelBufferIOSurfacePropertiesKey as String:[:] as [String:Any]])
        track.alwaysCopiesSampleData=false
        guard reader.canAdd(track) else{throw Unsupported.decoder}
        reader.add(track)
        guard reader.startReading() else{throw Unsupported.decoder}
    }
    deinit{reader.cancelReading()}
    func frame(_ index:Int,_ r:Request)throws -> CVPixelBuffer{
        guard let sample=track.copyNextSampleBuffer(),
              abs(CMSampleBufferGetPresentationTimeStamp(sample).seconds*Double(r.numerator)/Double(r.denominator)-Double(config.first+index)) < 0.025,
              let px=CMSampleBufferGetImageBuffer(sample), CVPixelBufferGetWidth(px)==config.inputWidth,
              CVPixelBufferGetHeight(px)==config.inputHeight else {throw Unsupported.sample}
        return px
    }
}

final class GPU {
    let device: MTLDevice
    let pipeline: MTLComputePipelineState
    let queue: MTLCommandQueue
    let cache: CVMetalTextureCache
    init()throws{
        guard let d=MTLCreateSystemDefaultDevice(),d.readWriteTextureSupport == .tier2,
              let q=d.makeCommandQueue() else{throw Unsupported.device}
        device=d
        queue=q
        let lib=try d.makeLibrary(source:code,options:nil)
        guard let fn=lib.makeFunction(name:"composite") else{throw Unsupported.device}
        pipeline=try d.makeComputePipelineState(function:fn)
        var c:CVMetalTextureCache?
        guard CVMetalTextureCacheCreate(nil,nil,d,nil,&c)==kCVReturnSuccess,let tc=c else{throw Unsupported.texture}
        cache=tc
    }
    func texture(_ px: CVPixelBuffer,_ plane:Int) throws -> CVMetalTexture {
        var result:CVMetalTexture?
        let status=CVMetalTextureCacheCreateTextureFromImage(nil,cache,px,nil,plane==0 ? .r8Unorm:.rg8Unorm,
                       CVPixelBufferGetWidthOfPlane(px,plane),CVPixelBufferGetHeightOfPlane(px,plane),plane,&result)
        guard status==kCVReturnSuccess,let t=result else{throw Unsupported.texture}
        return t
    }
    func render(_ dst:CVPixelBuffer,_ frame:Int,_ sources:[Source],_ r: Request)throws{
        guard let cmd=queue.makeCommandBuffer() else{throw Unsupported.command}
        let planes=try [texture(dst,0),texture(dst,1)]
        var keep=[CVMetalTexture](),pixels=[CVPixelBuffer]()
        for (index,source) in sources.enumerated(){
            let l=source.config,pose=l.poses[frame],src=try source.frame(frame,r)
            pixels.append(src)
            let w=Float(l.width),h=Float(l.height),sw=Float(l.inputWidth),sh=Float(l.inputHeight)
            let scale=l.cover ? max(w/sw,h/sh) : min(w/sw,h/sh)
            let scaledWidth=max(2,(sw*scale/2).rounded(l.cover ? .up : .down)*2)
            let scaledHeight=max(2,(sh*scale/2).rounded(l.cover ? .up : .down)*2)
            for i in 0...1{
                let child=try texture(src,i)
                keep.append(child)
                guard let out=CVMetalTextureGetTexture(planes[i]),let input=CVMetalTextureGetTexture(child),
                      let enc=cmd.makeComputeCommandEncoder() else{throw Unsupported.command}
                var data:[Float]=[pose.x,pose.y,w,h,scaledWidth,scaledHeight,l.brightness,l.contrast,l.saturation,
                                  pose.opacity,Float(i),Float(index),pose.scanGain,pose.scanPhase]
                enc.setComputePipelineState(pipeline)
                enc.setTexture(input,index:0)
                enc.setTexture(out,index:1)
                enc.setBytes(&data,length:data.count*MemoryLayout<Float>.size,index:0)
                enc.dispatchThreads(MTLSize(width:out.width,height:out.height,depth:1),
                                    threadsPerThreadgroup:MTLSize(width:16,height:8,depth:1))
                enc.endEncoding()
            }
        }
        withExtendedLifetime((planes,keep,pixels)){
            cmd.commit()
            cmd.waitUntilCompleted()
        }
        if cmd.status != .completed{throw Unsupported.command}
    }
}

func compose(_ r:Request) async throws{
    guard (2...4096).contains(r.width),(2...4096).contains(r.height),
          (1...361).contains(r.count), (1...6).contains(r.layers.count),
          (1...60000).contains(r.numerator),(1...1001).contains(r.denominator),
          !r.still || r.count==1,r.layers.allSatisfy({$0.poses.count==r.count&&$0.first>=0&&$0.first<10000000})
          else{throw Unsupported.request}
    let gpu=try GPU()
    var sources=[Source]()
    for layer in r.layers{sources.append(try await Source(layer,r))}
    try renderSequence(r,gpu,sources)
}
func renderSequence(_ r:Request,_ gpu:GPU,_ sources:[Source]) throws{
    let url=URL(fileURLWithPath:r.output)
    let attrs:[String:Any]=[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                           kCVPixelBufferWidthKey as String:r.width,kCVPixelBufferHeightKey as String:r.height,
                           kCVPixelBufferMetalCompatibilityKey as String:true,
                           kCVPixelBufferIOSurfacePropertiesKey as String:[:] as [String:Any]]
    if r.still{
        var frame:CVPixelBuffer?
        guard CVPixelBufferCreate(nil,r.width,r.height,kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                                  attrs as CFDictionary,&frame)==kCVReturnSuccess,let px=frame else{throw Unsupported.texture}
        try gpu.render(px,0,sources,r)
        let context=CIContext(mtlDevice:gpu.device,options:[.cacheIntermediates:false])
        try context.writeJPEGRepresentation(of:CIImage(cvPixelBuffer:px),to:url,colorSpace:CGColorSpaceCreateDeviceRGB(),options:[:])
        return
    }
    let writer=try AVAssetWriter(url:url,fileType:.mp4)
    let fps=Double(r.numerator)/Double(r.denominator)
    let settings:[String:Any]=[AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:r.width,AVVideoHeightKey:r.height,
       AVVideoEncoderSpecificationKey:[kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder as String:true],
       AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:max(1600000,Int(Double(r.width*r.height)*fps*0.42)),
            AVVideoMaxKeyFrameIntervalKey:min(12,max(1,Int((fps/4).rounded()))),AVVideoAllowFrameReorderingKey:false,
            AVVideoExpectedSourceFrameRateKey:fps,AVVideoProfileLevelKey:AVVideoProfileLevelH264HighAutoLevel]]
    let input=AVAssetWriterInput(mediaType:.video,outputSettings:settings)
    input.mediaTimeScale=Int32(r.numerator)
    let adapter=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:attrs)
    guard writer.canAdd(input) else{throw Unsupported.writer}
    writer.add(input)
    guard writer.startWriting() else{throw Unsupported.writer}
    writer.startSession(atSourceTime:.zero)
    guard let pool=adapter.pixelBufferPool else{throw Unsupported.writer}
    let clock: (Int) -> CMTime = {n in CMTime(value:Int64(n*r.denominator),timescale:Int32(r.numerator))}
    for n in 0..<r.count {
        try autoreleasepool {
            let until=Date().addingTimeInterval(3)
            while !input.isReadyForMoreMediaData {
                guard writer.status == .writing,Date()<until else{throw Unsupported.timeout}
                Thread.sleep(forTimeInterval:0.001)
            }
            var frame:CVPixelBuffer?
            guard CVPixelBufferPoolCreatePixelBuffer(nil,pool,&frame)==kCVReturnSuccess,let px=frame else{throw Unsupported.writer}
            try gpu.render(px,n,sources,r)
            guard adapter.append(px,withPresentationTime:clock(n)) else{throw Unsupported.writer}
        }
    }
    writer.endSession(atSourceTime:clock(r.count))
    input.markAsFinished()
    let done=DispatchSemaphore(value:0)
    writer.finishWriting{done.signal()}
    guard done.wait(timeout:.now()+5) == .success, writer.status == .completed else{throw Unsupported.writer}
}
do{
    guard CommandLine.arguments.count==2 else{throw Unsupported.request}
    let data=try Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1]))
    try await compose(JSONDecoder().decode(Request.self,from:data))
    print("metal")
}catch{
    FileHandle.standardError.write(Data("Metal preview unavailable \(error)\n".utf8))
    exit(2)
}
