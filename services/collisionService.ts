import type {
  WorkflowEntity,
  BlueprintConfig,
  ProfileTokens,
  LogEntry,
  TransitionRule,
} from "@/types";
import { createEntity, fetchEntities, mutateEntity } from "@/lib/api";
import { makeLog } from "@/lib/logger";

type MutationResult = Awaited<ReturnType<typeof mutateEntity>>;

export class CollisionService {
  constructor(private addLog: (log: LogEntry) => void) {}

  async simulateCollision(
    tokens: ProfileTokens,
    blueprint: BlueprintConfig,
    entityType: string,
    profileId: string,
    aliceRole: string,
    bobRole: string,
    seedAttributes: Record<string, unknown>,
    onEntityUpdate: (profileId: string, entities: WorkflowEntity[]) => void,
    onOutcomeUpdate: (
      alice: "idle" | "winner" | "loser",
      bob: "idle" | "winner" | "loser",
      entityId?: string,
    ) => void,
  ): Promise<void> {
    // Fetch fresh entities
    const freshEntities = await fetchEntities(tokens.alice, entityType);
    if (freshEntities.length > 0) {
      onEntityUpdate(profileId, freshEntities);
    }

    // Both operators must be allowed to make the move. Otherwise one of them is
    // rejected for their role and the race proves nothing about versions.
    const sharedRules = blueprint.transitions.filter(
      (t) =>
        t.allowed_roles.includes(aliceRole) &&
        t.allowed_roles.includes(bobRole),
    );
    if (sharedRules.length === 0) {
      this.addLog(
        makeLog(
          "error",
          "No transition in this blueprint is open to both operators",
          "system",
        ),
      );
      return;
    }

    let target = freshEntities.find((e) =>
      sharedRules.some((t) => t.from_state === e.currentState),
    );

    // Earlier races may have moved every entity past the shared steps.
    if (!target) {
      try {
        target = await createEntity(
          tokens.alice,
          entityType,
          sharedRules[0].from_state,
          seedAttributes,
        );
      } catch {
        this.addLog(
          makeLog("error", "Could not add an entity for the race", "system"),
        );
        return;
      }
      onEntityUpdate(profileId, [target, ...freshEntities]);
      this.addLog(
        makeLog(
          "info",
          `Added entity ${target.id.slice(0, 8)}… for the race`,
          "system",
          `state: ${target.currentState}`,
        ),
      );
    }

    const { currentState } = target;
    const rule = sharedRules.find((t) => t.from_state === currentState)!;

    // Set up collision state
    onOutcomeUpdate("idle", "idle", target.id);

    const alicePayload = this.buildPayload(rule, "alice");
    const bobPayload = this.buildPayload(rule, "bob");

    this.logCollisionStart(target, rule, alicePayload, bobPayload);

    // Execute parallel mutations
    const [aliceResult, bobResult] = await Promise.all([
      mutateEntity(
        tokens.alice,
        target.id,
        rule.from_state,
        rule.to_state,
        target.version,
        alicePayload,
      ),
      mutateEntity(
        tokens.bob,
        target.id,
        rule.from_state,
        rule.to_state,
        target.version,
        bobPayload,
      ),
    ]);

    // Process results
    this.processCollisionResults(
      aliceResult,
      bobResult,
      target,
      onOutcomeUpdate,
    );
  }

  private buildPayload(
    rule: TransitionRule,
    prefix: string,
  ): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    Object.entries(rule.payload_schema).forEach(([key, schema]) => {
      if (schema.type === "string") {
        payload[key] = key.includes("driver")
          ? `${prefix}_driver`
          : `${prefix}_${key}`;
      } else if (schema.type === "number") {
        payload[key] = prefix === "alice" ? 100 : 200;
      } else {
        payload[key] = prefix;
      }
    });
    return payload;
  }

  private logCollisionStart(
    target: WorkflowEntity,
    rule: TransitionRule,
    alicePayload: Record<string, unknown>,
    bobPayload: Record<string, unknown>,
  ) {
    this.addLog(
      makeLog(
        "info",
        `Collision race — entity: ${target.id.slice(0, 8)}… v${target.version}`,
        "system",
        `targeting: ${rule.from_state} → ${rule.to_state}`,
      ),
    );
    this.addLog(
      makeLog(
        "info",
        `Alice payload: ${JSON.stringify(alicePayload)}`,
        "alice",
      ),
    );
    this.addLog(
      makeLog("info", `Bob payload: ${JSON.stringify(bobPayload)}`, "bob"),
    );
  }

  private processCollisionResults(
    aliceResult: MutationResult,
    bobResult: MutationResult,
    target: WorkflowEntity,
    onOutcomeUpdate: (
      alice: "idle" | "winner" | "loser",
      bob: "idle" | "winner" | "loser",
      entityId?: string,
    ) => void,
  ) {
    onOutcomeUpdate(
      aliceResult.success ? "winner" : "loser",
      bobResult.success ? "winner" : "loser",
      target.id,
    );

    const results = [
      { actor: "alice", name: "Alice", result: aliceResult },
      { actor: "bob", name: "Bob", result: bobResult },
    ] as const;
    let commits = 0;
    let collisions = 0;

    for (const { actor, name, result } of results) {
      if (result.success) {
        commits++;
        this.addLog(
          makeLog(
            "success",
            `${name} committed — v${result.entity?.version}`,
            actor,
            `state: ${result.entity?.currentState}`,
          ),
        );
      } else if (result.error?.code === "MUTATION_COLLISION") {
        collisions++;
        this.addLog(
          makeLog(
            "collision",
            `${name} rejected — version already changed`,
            actor,
            `stale version: v${result.error.stale_version}`,
          ),
        );
      } else {
        this.addLog(
          makeLog(
            "error",
            `${name} failed — ${result.error?.message ?? "unknown error"}`,
            actor,
          ),
        );
      }
    }

    this.addLog(
      commits === 1 && collisions === 1
        ? makeLog(
            "telemetry",
            "OCC barrier held — one atomic commit, one version rejection",
            "system",
          )
        : makeLog("error", "Race inconclusive — try again", "system"),
    );
  }
}
