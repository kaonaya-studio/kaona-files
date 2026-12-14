import UIKit
import WebKit
import Capacitor

final class KaonaBridgeViewController: CAPBridgeViewController {
    override var preferredStatusBarStyle: UIStatusBarStyle {
        return .lightContent
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(KaonaMediaCompressorPlugin())
        bridge?.registerPluginInstance(KaonaDocumentScannerPlugin())
        bridge?.registerPluginInstance(KaonaFolderAccessPlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
        pushNativeSafeAreaInsets()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        pushNativeSafeAreaInsets()
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        pushNativeSafeAreaInsets()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        pushNativeSafeAreaInsets()
    }

    func pushNativeSafeAreaInsets() {
        let insets = view.window?.safeAreaInsets ?? view.safeAreaInsets
        let top = Int(ceil(insets.top))
        let bottom = Int(ceil(insets.bottom))
        let left = Int(ceil(insets.left))
        let right = Int(ceil(insets.right))

        let js = """
        (function() {
          var root = document.documentElement;
          if (!root) return;
          root.dataset.iosNative = '1';
          root.style.setProperty('--kaona-native-safe-top', '\(top)px');
          root.style.setProperty('--kaona-native-safe-bottom', '\(bottom)px');
          root.style.setProperty('--kaona-native-safe-left', '\(left)px');
          root.style.setProperty('--kaona-native-safe-right', '\(right)px');
        })();
        """
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        let bridgeVC = KaonaBridgeViewController()
        let win = UIWindow(windowScene: windowScene)
        win.backgroundColor = UIColor(red: 11.0 / 255.0, green: 12.0 / 255.0, blue: 16.0 / 255.0, alpha: 1.0)
        win.rootViewController = bridgeVC
        win.makeKeyAndVisible()
        self.window = win

        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
            bridgeVC.pushNativeSafeAreaInsets()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            bridgeVC.pushNativeSafeAreaInsets()
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)

        if !connectionOptions.urlContexts.isEmpty {
            forwardOpenedURLs(connectionOptions.urlContexts)
        }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        if let vc = window?.rootViewController as? KaonaBridgeViewController {
            vc.pushNativeSafeAreaInsets()
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
        forwardOpenedURLs(URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    private func forwardOpenedURLs(_ contexts: Set<UIOpenURLContext>) {
        for ctx in contexts {
            let url = ctx.url
            guard url.isFileURL else { continue }
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let accessed = url.startAccessingSecurityScopedResource()
                defer {
                    if accessed {
                        url.stopAccessingSecurityScopedResource()
                    }
                }
                guard let data = try? Data(contentsOf: url), data.count <= 85 * 1024 * 1024 else {
                    return
                }
                // Serialize the file name as JSON instead of escaping it by hand
                // (quotes, backslashes, line breaks and any Unicode are handled by the encoder)
                guard let nameJsonData = try? JSONSerialization.data(withJSONObject: [url.lastPathComponent], options: []),
                      let nameJsonArray = String(data: nameJsonData, encoding: .utf8) else {
                    return
                }
                let base64 = data.base64EncodedString()
                let script = """
                (function() {
                  var item = { name: \(nameJsonArray)[0], base64: '\(base64)' };
                  if (typeof window.__kaonaReceiveNativeFile === 'function') {
                    window.__kaonaReceiveNativeFile(item);
                  } else {
                    window.__kaonaPendingNativeFiles = window.__kaonaPendingNativeFiles || [];
                    window.__kaonaPendingNativeFiles.push(item);
                  }
                })();
                """
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                    if let vc = self?.window?.rootViewController as? CAPBridgeViewController {
                        vc.webView?.evaluateJavaScript(script, completionHandler: nil)
                    }
                }
            }
        }
    }
}
