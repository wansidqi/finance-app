import NitroNotificationsHost
import NitroUIRuntime
import UIKit

final class SceneDelegate: NitroUISceneDelegate {
  override func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    Notifications.sceneWillConnect(options: connectionOptions)
    super.scene(scene, willConnectTo: session, options: connectionOptions)
  }
}
