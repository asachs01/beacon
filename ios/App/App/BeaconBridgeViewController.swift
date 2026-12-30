import Capacitor

/**
 Registers RemoteShell before the first page loads. SceneDelegate instantiates
 this controller as the window root (Main.storyboard no longer owns the window).
 */
class BeaconBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(RemoteShellPlugin())
        bridge?.registerPluginInstance(DirectHttpPlugin())
    }
}
