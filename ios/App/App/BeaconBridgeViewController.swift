import Capacitor

/**
 Registers RemoteShell before the first page loads. The storyboard points at
 this controller instead of Capacitor's default.
 */
class BeaconBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(RemoteShellPlugin())
        bridge?.registerPluginInstance(DirectHttpPlugin())
    }
}
