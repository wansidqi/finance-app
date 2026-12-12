export type GoalStatus = "ACTIVE" | "COMPLETED";

/** One allocation a goal draws from. */
export interface GoalSource {
  id: number;
  goal_id: number;
  allocation_id: number;
  /** RM reserved from the allocation; null = whatever is left in it after fixed reservations. */
  earmark_amount: number | null;
}

/** A source with what it is actually backed by right now. */
export interface GoalSourceProgress extends GoalSource {
  allocation_label: string;
  account_id: number | null;
  account_name: string | null;
  /** RM this source really holds for the goal now (0 when the allocation is gone or empty). */
  backed: number;
  /** earmark - backed for fixed reservations; 0 for "whatever is left" sources. */
  shortfall: number;
  /** The allocation or its account was deleted/deactivated. */
  missing: boolean;
}

export interface Goal {
  id: number;
  name: string;
  /** Ionicons glyph name. */
  icon: string | null;
  target_amount: number;
  target_date: string | null;
  note: string | null;
  /** Freeform folder for grouping on the goals screen; null = Unfiled. */
  folder: string | null;
  /** Lower = funded first when an account runs short. */
  priority: number;
  status: GoalStatus;
  /** Amount held when the goal was marked complete (its reservations are released then). */
  completed_amount: number | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface GoalWithProgress extends Goal {
  sources: GoalSourceProgress[];
  /** Sum of backed amounts (or completed_amount for a completed goal). */
  current: number;
  /** current / target, 0..1. */
  progress: number;
  /** Total RM reserved but not backed by real money. */
  shortfall: number;
  reached: boolean;
}

/** An allocation that can back a goal, with how much of it is still unreserved. */
export interface GoalSourceOption {
  allocation_id: number;
  account_id: number;
  account_name: string;
  label: string;
  category: string;
  value: number;
  /** Fixed reservations by OTHER active goals. */
  reserved_by_others: number;
  /** max(0, value - reserved_by_others). */
  free: number;
}

export interface GoalSourceInput {
  allocation_id: number;
  earmark_amount: number | null;
}

export interface GoalInput {
  name: string;
  icon?: string | null;
  target_amount: number;
  target_date?: string | null;
  note?: string | null;
  /** Freeform folder for grouping; null/empty = Unfiled. */
  folder?: string | null;
  sources: GoalSourceInput[];
}
