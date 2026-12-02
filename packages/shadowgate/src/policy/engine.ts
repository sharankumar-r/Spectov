import type {
  Action,
  Channel,
  Finding,
  PolicyRule,
  SensitiveType,
  ShadowGateConfig,
} from '../schema.js';
import { isFirstPartyOrigin, matchUrlPattern } from './match.js';
import type { FindingAction } from './transform.js';

export interface PolicyDecision {
  action: Action;
  matchedPattern: string;
  isFallback: boolean;
  isFirstParty: boolean;
  onUninspectable: 'allow' | 'block' | 'log_only';
  onError: 'fail-open' | 'fail-closed';
  reason: string;
}

export interface EvaluateRequestInput {
  destination: string;
  channel: Channel;
  inspectable: 'yes' | 'partial' | 'no';
  findings: Finding[];
  matchedValues?: Map<Finding, string>;
}

export interface EvaluatedRequestDecision {
  overallAction: Action;
  reason: string;
  matchedPattern: string;
  isFirstParty: boolean;
  isFallback: boolean;
  onError: 'fail-open' | 'fail-closed';
  findingActions: FindingAction[];
}

const ACTION_SEVERITY: Record<Action, number> = {
  allow: 0,
  log_only: 1,
  generalise: 2,
  redact: 3,
  drop: 4,
  block: 5,
};

export class PolicyEngine {
  private config: ShadowGateConfig;
  private fallbackRule: PolicyRule;

  constructor(config: ShadowGateConfig) {
    this.config = config;
    const foundFallback = config.policies.find(
      (p) => p.match === '*' || p.match === 'default' || p.match === 'https://*/*' || p.match === 'http*://*/*',
    );
    this.fallbackRule = foundFallback ?? {
      match: '*',
      defaultAction: 'drop',
      onError: config.onError,
      onUninspectable: 'block',
    };
  }

  private findMatchingRule(destinationUrl: string): { rule: PolicyRule; isFallback: boolean } {
    for (const rule of this.config.policies) {
      if (
        rule.match !== '*' &&
        rule.match !== 'default' &&
        rule.match !== 'https://*/*' &&
        rule.match !== 'http*://*/*'
      ) {
        if (matchUrlPattern(rule.match, destinationUrl)) {
          return { rule, isFallback: false };
        }
      }
    }
    return { rule: this.fallbackRule, isFallback: true };
  }

  /**
   * Evaluates a single destination URL against configured policies, applying perType override if sensitiveType is specified.
   */
  public evaluate(destinationUrl: string, sensitiveType?: SensitiveType): PolicyDecision {
    const isFirstParty = isFirstPartyOrigin(destinationUrl, this.config.firstPartyOrigins);
    const { rule, isFallback } = this.findMatchingRule(destinationUrl);

    // Explicit non-fallback rule always governs trusted/configured destinations;
    // first-party destinations with no specific rule default to 'allow'.
    if (isFallback && isFirstParty) {
      return {
        action: 'allow',
        matchedPattern: 'first_party',
        isFallback: false,
        isFirstParty: true,
        onUninspectable: 'allow',
        onError: this.config.onError,
        reason: 'first_party',
      };
    }

    let action = rule.defaultAction;
    let reason = `Matched policy rule "${rule.match}" defaultAction=${action}`;

    if (sensitiveType && rule.perType?.[sensitiveType]) {
      action = rule.perType[sensitiveType]!;
      reason = `Matched policy rule "${rule.match}" perType[${sensitiveType}]=${action}`;
    }

    return {
      action,
      matchedPattern: rule.match,
      isFallback,
      isFirstParty,
      onUninspectable: rule.onUninspectable ?? 'block',
      onError: rule.onError ?? this.config.onError,
      reason,
    };
  }

  /**
   * Evaluates a full request interception event with findings, confidence thresholds, and inspectability guarantees.
   */
  public evaluateRequest(input: EvaluateRequestInput): EvaluatedRequestDecision {
    const { destination, channel, inspectable, findings, matchedValues } = input;
    const isFirstParty = isFirstPartyOrigin(destination, this.config.firstPartyOrigins);
    const { rule, isFallback } = this.findMatchingRule(destination);
    const onError = rule.onError ?? this.config.onError;
    const onUninspectable = rule.onUninspectable ?? 'block';

    // Monitor mode never modifies or blocks outbound requests
    if (this.config.mode === 'monitor') {
      if (isFirstParty && isFallback) {
        return {
          overallAction: 'allow',
          reason: 'first_party',
          matchedPattern: 'first_party',
          isFirstParty: true,
          isFallback: false,
          onError,
          findingActions: [],
        };
      }
      return {
        overallAction: 'log_only',
        reason: 'monitor_mode',
        matchedPattern: rule.match,
        isFirstParty,
        isFallback,
        onError,
        findingActions: findings.map((f) => ({ finding: f, action: 'log_only' })),
      };
    }

    // 1. First-party origin without overriding explicit non-fallback rule defaults to allow
    if (isFirstParty && isFallback) {
      return {
        overallAction: 'allow',
        reason: 'first_party: Permitted egress to configured first-party origin',
        matchedPattern: 'first_party',
        isFirstParty: true,
        isFallback: false,
        onError,
        findingActions: findings.map((f) => ({ finding: f, action: 'allow' })),
      };
    }

    // 2. Uninspectable payloads NEVER default to safe; enforce policy's onUninspectable
    if (inspectable === 'no') {
      const action: Action = onUninspectable;
      return {
        overallAction: action,
        reason: `Uninspectable payload on channel=${channel} handled by onUninspectable=${action} (policy "${rule.match}")`,
        matchedPattern: rule.match,
        isFirstParty,
        isFallback,
        onError,
        findingActions: [],
      };
    }

    // 3. No sensitive findings -> allow outbound transmission
    if (findings.length === 0) {
      if (inspectable === 'partial') {
        return {
          overallAction: onUninspectable,
          reason: `Partially inspectable payload on channel=${channel} handled by onUninspectable=${onUninspectable} (policy "${rule.match}")`,
          matchedPattern: rule.match,
          isFirstParty,
          isFallback,
          onError,
          findingActions: [],
        };
      }
      return {
        overallAction: 'allow',
        reason: `No sensitive findings detected across ${channel} payload`,
        matchedPattern: rule.match,
        isFirstParty,
        isFallback,
        onError,
        findingActions: [],
      };
    }

    // 4. Evaluate each finding deterministically
    const minConfidence = this.config.minConfidence ?? 0.7;
    const lowConfidenceAction: Action = this.config.lowConfidenceAction ?? 'log_only';

    const findingActions: FindingAction[] = [];
    let highestAction: Action = 'allow';
    const reasons: string[] = [];

    for (const finding of findings) {
      const isLowConfidence = finding.confidence < minConfidence;
      let action: Action;

      if (isLowConfidence) {
        action = lowConfidenceAction;
        reasons.push(
          `${finding.type} at ${finding.location} (confidence=${finding.confidence.toFixed(2)} < min=${minConfidence}) -> ${action}`,
        );
      } else if (rule.perType?.[finding.type]) {
        action = rule.perType[finding.type]!;
        reasons.push(
          `${finding.type} via ${finding.via}(${finding.encoding}) matched perType rule on "${rule.match}" -> ${action}`,
        );
      } else {
        action = rule.defaultAction;
        reasons.push(
          `${finding.type} via ${finding.via}(${finding.encoding}) matched defaultAction on "${rule.match}" -> ${action}`,
        );
      }

      findingActions.push({
        finding,
        action,
        matchedValue: matchedValues?.get(finding),
      });

      if (ACTION_SEVERITY[action] > ACTION_SEVERITY[highestAction]) {
        highestAction = action;
      }
    }

    return {
      overallAction: highestAction,
      reason: reasons.join('; '),
      matchedPattern: rule.match,
      isFirstParty,
      isFallback,
      onError,
      findingActions,
    };
  }

  public getDestinationFailureMode(destinationUrl: string): 'fail-open' | 'fail-closed' {
    const decision = this.evaluate(destinationUrl);
    return decision.onError;
  }
}
