import { parse } from "@babel/parser";
import type { Expression, Node } from "@babel/types";
import { strip } from "@luxass/strip-json-comments";

class ConfigError extends Error {
    constructor(reason: string, node?: Node) {
        const pos = node?.loc?.start;
        super(pos ? `${reason} (${pos.line}:${pos.column + 1})` : reason);
    }
}

// Only unwrap syntax that has no effect on the value at runtime.
function unwrap(node: Node): Node {
    while (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression" || node.type === "TSTypeAssertion") {
        node = node.expression;
    }
    return node;
}

function literal(node: Node): unknown {
    node = unwrap(node);
    switch (node.type) {
        case "StringLiteral":
        case "BooleanLiteral":
        case "NumericLiteral":
            return node.value;
        case "NullLiteral":
            return null;
        case "UnaryExpression":
            if (node.operator === "-" && node.argument.type === "NumericLiteral") return -node.argument.value;
            break;
        case "ArrayExpression":
            return node.elements.map(element => {
                if (!element) throw new ConfigError("Sparse arrays are not supported", node);
                return literal(element);
            });
        case "ObjectExpression":
            return Object.fromEntries(node.properties.map(property => {
                if (property.type !== "ObjectProperty" || property.computed || property.shorthand) {
                    throw new ConfigError("Expected a static key and value", property);
                }
                const key = property.key;
                if (key.type !== "Identifier" && key.type !== "StringLiteral" && key.type !== "NumericLiteral") {
                    throw new ConfigError("Unsupported key", key);
                }
                return [key.type === "Identifier" ? key.name : key.value, literal(property.value)];
            }));
    }
    throw new ConfigError("Expected a literal value", node);
}

function isModuleExports(node: Node): boolean {
    return node.type === "MemberExpression" && !node.computed &&
        node.object.type === "Identifier" && node.object.name === "module" &&
        node.property.type === "Identifier" && node.property.name === "exports";
}

function isCommonJsExport(node: Node): boolean {
    if (isModuleExports(node)) return true;
    if (node.type !== "MemberExpression" || node.computed) return false;
    return isModuleExports(node.object) || (node.object.type === "Identifier" && node.object.name === "exports");
}

function readModule(code: string): unknown {
    const { body } = parse(code, { sourceType: "unambiguous", plugins: ["typescript"] }).program;
    const declarations = new Map<string, Expression>();
    const exports: Node[] = [];
    for (const statement of body) {
        const named = statement.type === "ExportNamedDeclaration";
        const declaration = named ? statement.declaration : statement;
        if (declaration?.type === "VariableDeclaration") {
            for (const { id, init } of declaration.declarations) {
                if (id.type === "Identifier" && init) {
                    declarations.set(id.name, init);
                    if (named) exports.push(init);
                }
            }
        } else if (statement.type === "ExportDefaultDeclaration") {
            exports.push(statement.declaration);
        } else if (named && !statement.source && statement.exportKind !== "type") {
            for (const spec of statement.specifiers) {
                if (spec.type === "ExportSpecifier" && spec.exportKind !== "type") exports.push(spec.local);
            }
        } else if (statement.type === "ExpressionStatement" && statement.expression.type === "AssignmentExpression") {
            const { left, operator, right } = statement.expression;
            if (operator === "=" && isCommonJsExport(left)) {
                exports.push(right);
            }
        }
    }
    if (exports.length !== 1) throw new ConfigError("Expected one exported configuration", exports[1]);
    let value = unwrap(exports[0]);
    if (value.type === "Identifier") value = unwrap(declarations.get(value.name) ?? value);
    if (value.type !== "ObjectExpression") throw new ConfigError("Expected an exported object literal", value);
    return literal(value);
}

export function parseCodeToConfig(code: string, file = ""): unknown {
    try {
        if (/\.jsonc?$/.test(file) || (!file && /^[\s\uFEFF]*[\[{]/.test(strip(code)))) {
            return JSON.parse(strip(code.replace(/^\uFEFF/, ""), { trailingCommas: true }));
        }
        return readModule(code);
    } catch (error) {
        // Parser messages can contain excerpts from credentials and other private values.
        let reason = "Invalid syntax";
        if (error instanceof ConfigError) reason = error.message;
        else if (error instanceof SyntaxError && "loc" in error) {
            const pos = error.loc as { line: number; column: number };
            reason += ` (${pos.line}:${pos.column + 1})`;
        }
        throw new Error(`[nil-config] Invalid Config File. ${file} ${reason}`);
    }
}
