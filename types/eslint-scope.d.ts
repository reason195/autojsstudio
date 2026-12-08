declare module "eslint-scope" {
  interface ScopeIdentifier {
    name: string;
    start: number;
    loc?: { start: { line: number; column: number } };
  }

  interface ScopeNode {
    kind?: string;
    parent?: { kind?: string };
  }

  interface Definition {
    type: string;
    node?: ScopeNode;
    parent?: ScopeNode;
    name?: ScopeIdentifier;
  }

  interface Reference {
    identifier: ScopeIdentifier;
    init?: boolean;
    isRead(): boolean;
    isWrite(): boolean;
  }

  interface Variable {
    name: string;
    defs: Definition[];
    references: Reference[];
  }

  interface Scope {
    variables: Variable[];
    through: Reference[];
  }

  interface ScopeManager {
    scopes: Scope[];
    globalScope: Scope;
  }

  export function analyze(
    node: object,
    options: Record<string, unknown>,
  ): ScopeManager;
}
