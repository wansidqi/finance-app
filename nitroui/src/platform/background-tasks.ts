import { BackgroundTasks } from "app-backgroundtasks";

/**
 * `expo-background-task` + `expo-task-manager` subset used by the app's
 * three `*-background-task` services, backed by the local
 * `app-backgroundtasks` Nitro module.
 *
 * Both Expo namespace imports map onto this one module, so it flat-exports
 * both surfaces:
 *   `import * as BackgroundTask from "@/platform/background-tasks"`
 *     -> BackgroundTaskResult, registerTaskAsync, triggerTaskWorkerForTestingAsync
 *   `import * as TaskManager from "@/platform/background-tasks"`
 *     -> defineTask, isTaskRegisteredAsync
 *
 * CRITICAL design constraint: NitroUI has NO headless JS runtime — JS
 * cannot run while the app is in the background. The native side
 * (WorkManager on Android, BGAppRefreshTask on iOS) only sets a per-task
 * "pending" flag when its periodic worker fires. On the next foreground
 * launch, {@link drainPendingBackgroundTasks} consumes each defined task's
 * flag and runs its executor then. Scheduling semantics match Expo's;
 * the work happens at next app open instead of truly in the background.
 * The parent app must call `drainPendingBackgroundTasks()` at startup
 * (after the service modules have been imported so their `defineTask`
 * side effects have run).
 *
 * This deviates from expo-background-task in one visible way:
 * `BackgroundTaskResult` values are the strings "success"/"failed" here
 * (Expo's are numeric 1/2), per the port's decided spec. Nothing outside
 * the executors compares them, and the executors only return them.
 */

/** Mirrors expo-background-task's `BackgroundTaskResult` enum (string-valued here). */
export const BackgroundTaskResult = {
  Success: "success",
  Failed: "failed",
} as const;

export type BackgroundTaskResultValue =
  (typeof BackgroundTaskResult)[keyof typeof BackgroundTaskResult];

/**
 * A registered task body. Expo passes a `{ data, error, executionInfo }`
 * body; our executors ignore their arguments (they read straight from the
 * on-device DB), so the body is optional and unused.
 */
export type TaskExecutor = (
  body?: unknown,
) => Promise<BackgroundTaskResultValue> | BackgroundTaskResultValue;

/** Registered executors, keyed by task name. Populated at module load by the services' `defineTask` side effects. */
const executors = new Map<string, TaskExecutor>();

/** expo-task-manager: registers the executor for `name` (call at module load). */
export function defineTask(name: string, executor: TaskExecutor): void {
  executors.set(name, executor);
}

/** expo-task-manager: native periodic schedule exists for `name`? */
export async function isTaskRegisteredAsync(name: string): Promise<boolean> {
  return BackgroundTasks.isScheduled(name);
}

/**
 * expo-background-task: schedules the native periodic worker for `name`.
 * `minimumInterval` is in MINUTES (expo-background-task semantics: a floor
 * the OS may stretch, 15-minute platform minimum) — passed straight
 * through to the native `schedulePeriodic`.
 */
export async function registerTaskAsync(
  name: string,
  options?: { minimumInterval?: number },
): Promise<void> {
  const minutes = options?.minimumInterval ?? 12 * 60;
  BackgroundTasks.schedulePeriodic(name, minutes);
}

/** expo-background-task: cancels the native periodic worker for `name`. */
export async function unregisterTaskAsync(name: string): Promise<void> {
  BackgroundTasks.cancelPeriodic(name);
}

async function runExecutor(name: string, executor: TaskExecutor): Promise<BackgroundTaskResultValue> {
  try {
    const result = await executor();
    return result === BackgroundTaskResult.Failed
      ? BackgroundTaskResult.Failed
      : BackgroundTaskResult.Success;
  } catch (err) {
    console.warn(`Background task ${name} failed`, err);
    return BackgroundTaskResult.Failed;
  }
}

/**
 * expo-background-task testing helper: runs ALL registered executors now
 * (in the foreground) instead of waiting for the OS. Resolves true iff at
 * least one task was defined and every run succeeded — the boolean shape
 * Expo's `triggerTaskWorkerForTestingAsync` returns (`Promise<boolean>`),
 * reduced to the aggregate the services/tests actually observe.
 */
export async function triggerTaskWorkerForTestingAsync(): Promise<boolean> {
  if (executors.size === 0) return false;
  const results = await Promise.all(
    [...executors.entries()].map(([name, executor]) => runExecutor(name, executor)),
  );
  return results.every(
    (result) => result === BackgroundTaskResult.Success,
  );
}

/**
 * Drains native pending flags: for each defined task whose native worker
 * fired since the last drain, consumes the flag and runs its executor.
 * Returns the per-task results (only tasks that actually ran).
 *
 * This is the foreground-launch half of the background-task design (see
 * the module comment) — call once at startup. Not part of Expo's API; the
 * parent wires it in.
 */
export async function drainPendingBackgroundTasks(): Promise<
  Record<string, BackgroundTaskResultValue>
> {
  const results: Record<string, BackgroundTaskResultValue> = {};
  for (const [name, executor] of executors.entries()) {
    if (BackgroundTasks.consumePending(name)) {
      results[name] = await runExecutor(name, executor);
    }
  }
  return results;
}

/** Named namespaces, for callers that prefer them over the flat exports. */
export const TaskManager = {
  defineTask,
  isTaskRegisteredAsync,
};

export const BackgroundTask = {
  BackgroundTaskResult,
  registerTaskAsync,
  unregisterTaskAsync,
  triggerTaskWorkerForTestingAsync,
};
