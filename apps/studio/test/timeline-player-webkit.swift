import AppKit
import WebKit

// Link with -framework AVKit as in src-tauri/build.rs.
// Local integration probe. The caller supplies an isolated Studio URL and a JS test body.
// Only the browser owned by this process can receive the click.
final class Probe: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let window=NSWindow(contentRect:NSRect(x:0,y:0,width: Int(CommandLine.arguments.dropFirst(3).first ?? "") ?? 800,height: Int(CommandLine.arguments.dropFirst(4).first ?? "") ?? 540),styleMask:[.titled],backing:.buffered,defer:false)
    let config=WKWebViewConfiguration()
    var page:WKWebView!
    var started=false
    // Optional clock in the native window process, independent of page
    // JS and of the video decoder. Do not subtract these pauses from the
    // measured frame gaps. They are context for investigating a slow run.
    var heartbeat: DispatchSourceTimer?
    var previousTick: TimeInterval = 0
    var mainGaps = [(TimeInterval, Int)]()
    var visibleEvents = [(TimeInterval, Bool)]()
    func observeWindow() {
        guard ProcessInfo.processInfo.environment["VIDEO_STUDIO_PROBE_CLOCK"] == "1" else { return }
        let timer=DispatchSource.makeTimerSource(queue:.main)
        timer.schedule(deadline:.now(),repeating:.milliseconds(20),leeway:.milliseconds(3))
        timer.setEventHandler { [weak self] in
            guard let self else {return}
            let now=ProcessInfo.processInfo.systemUptime
            let milliseconds=Int(((now-self.previousTick)*1000).rounded())
            if self.previousTick>0 && milliseconds>=60 && self.mainGaps.count<100 {
                self.mainGaps.append((now,milliseconds))
            }
            self.previousTick=now
            let visible=self.window.occlusionState.contains(.visible)
            if self.visibleEvents.last?.1 != visible && self.visibleEvents.count<100 {
                self.visibleEvents.append((now,visible))
            }
        }
        heartbeat=timer
        timer.resume()
    }
    func timing(_ m:[String:Any])->[String:Any] {
        guard heartbeat != nil, let elapsed=m["elapsed"] as? NSNumber, m["paints"] != nil else{return m}
        let start=ProcessInfo.processInfo.systemUptime - elapsed.doubleValue/1000
        func offset(_ time:TimeInterval)->Int{Int(((time-start)*1000).rounded())}
        var data=m
        data["nativeGaps"]=mainGaps.map{[offset($0.0),$0.1]}
        if let seeking=m["seekingMs"] as? NSNumber, let first=m["first"] as? NSNumber {
            let zero=start - (seeking.doubleValue + first.doubleValue)/1000
            let length=Int(seeking.doubleValue.rounded())
            data["nativeSeekGaps"]=mainGaps.compactMap { tick, gap -> [Int]? in
                let end=Int(((tick-zero)*1000).rounded())
                return end>=0 && end-gap<length ? [end,gap] : nil
            }
        }
        data["nativeVisibility"]=visibleEvents.map{[offset($0.0),$0.1 ? 1 : 0]}
        return data
    }
    func start(){
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self,name:"transport")
        page=WKWebView(frame:window.contentView!.bounds,configuration:config)
        page.navigationDelegate=self
        window.contentView=page
        window.makeKeyAndOrderFront(nil)
        observeWindow()
        page.load(URLRequest(url:URL(string:CommandLine.arguments[1])!))
    }
    func webView(_ view:WKWebView,didFinish navigation:WKNavigation!){
        guard !started else{return};started=true
        do {
            let body=try String(contentsOfFile:CommandLine.arguments[2],encoding:.utf8)
            page.callAsyncJavaScript(body,arguments:[:],in:nil,in:.page) { result in
                if case .failure(let error)=result{fputs("\(error)\n",stderr);exit(3)}
            }
        } catch{fputs("\(error)\n",stderr);exit(3)}
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
        guard let m=message.body as? [String:Any] else{return}
        if let points=m["drag"] as? [[Double]], points.count>=2 && points.allSatisfy({$0.count==2}) {
            // Let WebKit dispatch pointerdown and acquire capture before sending movement.
            for (i,xy) in points.enumerated() {
                DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * 0.045) { [self] in
                    let pos=page.convert(NSPoint(x:xy[0],y:xy[1]),to:nil)
                    let type:NSEvent.EventType = i==0 ? .leftMouseDown : (i==points.count-1 ? .leftMouseUp : .leftMouseDragged)
                    if let event=NSEvent.mouseEvent(with:type,location:pos,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:window.windowNumber,context:nil,eventNumber:i,clickCount:1,pressure:1) {
                        // The test window may not own keyboard focus. Deliver the gesture
                        // directly to the same native view used for trusted clicks below.
                        switch type {
                        case .leftMouseDown: page.mouseDown(with:event)
                        case .leftMouseDragged: page.mouseDragged(with:event)
                        default: page.mouseUp(with:event)
                        }
                    }
                }
            }
        } else if m["click"] != nil {
            let xy=m["click"] as? [Double] ?? [50,35]
            guard xy.count==2 else{return}
            let p=page.convert(NSPoint(x:xy[0],y:xy[1]),to:nil)
            let now=ProcessInfo.processInfo.systemUptime
            for type:NSEvent.EventType in [.leftMouseDown,.leftMouseUp] {
                if let e=NSEvent.mouseEvent(with:type,location:p,modifierFlags:[],timestamp:now,windowNumber:window.windowNumber,context:nil,eventNumber:1,clickCount:1,pressure:1){
                    // Deliver to this WebView even when another application owns the key window.
                    if type == .leftMouseDown {page.mouseDown(with:e)} else {page.mouseUp(with:e)}
                }
            }
        } else {
            if let data=try? JSONSerialization.data(withJSONObject:timing(m)),let line=String(data:data,encoding:.utf8){print(line)}
            exit(m["error"] == nil ? 0 : 4)
        }
    }
}
let app=NSApplication.shared
app.setActivationPolicy(.accessory)
let probe=Probe();probe.start()
DispatchQueue.main.asyncAfter(deadline:.now()+100){fputs("WKWebView transport timeout\n",stderr);exit(5)}
app.run()
