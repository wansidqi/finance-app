package com.margelo.nitro.app.applifecycle

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ProcessLifecycleOwner
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget

class HybridAppLifecycle : HybridAppLifecycleSpec() {

  companion object : HybridAppLifecycleSpec.Companion {
    private const val STATE_ACTIVE = "active"
    private const val STATE_BACKGROUND = "background"

    @Volatile
    private var currentState: String = STATE_ACTIVE

    private val listeners = mutableSetOf<Callback<(state: String) -> Unit>>()

    private var observerRegistered = false

    /**
     * Registers the process-lifecycle observer (once) so foreground/background
     * transitions are tracked from before JavaScript runs. Called by
     * [AppLifecycleModule]; also called lazily from the JS entry points.
     */
    internal fun initialize() {
      synchronized(listeners) {
        if (observerRegistered) return
        observerRegistered = true
      }
      val observer = LifecycleEventObserver { _, event ->
        when (event) {
          Lifecycle.Event.ON_START -> setState(STATE_ACTIVE)
          Lifecycle.Event.ON_STOP -> setState(STATE_BACKGROUND)
          else -> Unit
        }
      }
      ProcessLifecycleOwner.get().lifecycle.addObserver(observer)
    }

    private fun setState(state: String) {
      val snapshot: List<Callback<(state: String) -> Unit>>
      synchronized(listeners) {
        if (currentState == state) return
        currentState = state
        snapshot = listeners.toList()
      }
      emitState(state, snapshot)
    }

    private fun emitState(state: String, snapshot: List<Callback<(state: String) -> Unit>>) {
      for (listener in snapshot) {
        try {
          listener.callAndForget(state)
        } catch (_: Throwable) {
          // A listener whose JS runtime is gone must not break the others.
        }
      }
    }

    override fun getState(): String {
      initialize()
      return currentState
    }

    override fun addOnStateChangeListener(
      listener: Callback<(state: String) -> Unit>,
    ): ListenerSubscription {
      initialize()
      synchronized(listeners) {
        listeners.add(listener)
      }
      val remove: Callback<() -> Unit> =
        Callback.native {
          synchronized(listeners) {
            listeners.remove(listener)
          }
          Unit
        }
      return ListenerSubscription(remove)
    }
  }
}
