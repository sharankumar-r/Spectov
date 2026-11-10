import type { Action, PolicyRule, SensitiveType, ShadowGateConfig } from '../schema.js';
import { matchUrlPattern } from './match.js';

export interface PolicyDecision {
  action: Action;
  matchedPattern: string;
  isFallback: boolean;
  onUninspectable: 'allow' | 'block' | 'log_only';
  onError: 'fail-open' | 'fail-closed';
}

export class PolicyEngine {
  private config: ShadowGateConfig;
  private fallbackRule: PolicyRule;

  constructor(config: ShadowGateConfig) {
    this.config = config;
    const foundFallback = config.policies.find((p) => p.match === '*' || p.match === 'default');
    this.fallbackRule = foundFallback ?? {
      match: '*',
      defaultAction: 'drop',
      onError: config.onError,
      onUninspectable: 'block',
    };
  }

  /**
   * Evaluates destination URL against configured policies, applying perType override if sensitiveType is specified.
   */
  public evaluate(destinationUrl: string, sensitiveType?: SensitiveType): PolicyDecision {
    // 1. Iterate through policies to find the first matching specific rule (excluding fallback wildcard)
    for (const rule of this.config.policies) {
      if (rule.match !== '*' && rule.match !== 'default') {
        if (matchUrlPattern(rule.match, destinationUrl)) {
          let action = rule.defaultAction;
          if (sensitiveType && rule.perType?.[sensitiveType]) {
            action = rule.perType[sensitiveType]!;
          }
          return {
            action,
            matchedPattern: rule.match,
            isFallback: false,
            onUninspectable: rule.onUninspectable ?? 'block',
            onError: rule.onError ?? this.config.onError,
          };
        }
      }
    }

    // 2. Unknown destination follows configured fallback policy
    let fallbackAction = this.fallbackRule.defaultAction;
    if (sensitiveType && this.fallbackRule.perType?.[sensitiveType]) {
      fallbackAction = this.fallbackRule.perType[sensitiveType]!;
    }

    return {
      action: fallbackAction,
      matchedPattern: this.fallbackRule.match,
      isFallback: true,
      onUninspectable: this.fallbackRule.onUninspectable ?? 'block',
      onError: this.fallbackRule.onError ?? this.config.onError,
    };
  }

  public getDestinationFailureMode(destinationUrl: string): 'fail-open' | 'fail-closed' {
    const decision = this.evaluate(destinationUrl);
    return decision.onError;
  }
}
