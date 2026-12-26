package io.github.wisdomkm.flowbook

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class FlowPdfPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
    if (name == FlowPdfModule.NAME) {
      return FlowPdfModule(reactContext)
    }
    return null
  }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    return ReactModuleInfoProvider {
      mapOf(
        FlowPdfModule.NAME to ReactModuleInfo(
          FlowPdfModule.NAME,
          FlowPdfModule::class.java.name,
          false,
          false,
          false,
          false,
        ),
      )
    }
  }
}
