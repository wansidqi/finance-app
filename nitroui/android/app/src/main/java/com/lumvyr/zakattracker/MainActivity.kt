package com.lumvyr.zakattracker

import android.content.Intent
import com.margelo.nitro.app.deeplinks.DeepLinksModule
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    DeepLinksModule.onNewIntent(intent)
  }
}
