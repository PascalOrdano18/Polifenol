import type { CSSOptions } from "vite-plus";

type PostcssPlugin = NonNullable<
  Exclude<NonNullable<CSSOptions["postcss"]>, string>["plugins"]
>[number];

// The graph's stylesheet is its own Tailwind build whose theme reuses T3's token names
// (accent, muted) with other values, so every rule is confined to PolifenolHome's container.
const SCOPE = "[data-polifenol]";
const ROOT_SELECTOR = /^(?::root|:host|html|body)(?![\w-])/;

export function polifenolScope(): PostcssPlugin {
  return {
    postcssPlugin: "t3code:polifenol-scope",
    Once(root) {
      if (!/[\\/]polifenol[\\/]/.test(root.source?.input.file ?? "")) return;
      // Top-level rules and those in @layer/@media/@supports; nested rules inherit their scope.
      const scopeRules = (container: Pick<typeof root, "each">): void => {
        container.each((node) => {
          if (node.type === "rule") {
            node.selectors = node.selectors.map((selector) =>
              ROOT_SELECTOR.test(selector)
                ? selector.replace(ROOT_SELECTOR, SCOPE)
                : `${SCOPE} ${selector}`,
            );
          } else if (node.type === "atrule" && !node.name.endsWith("keyframes")) {
            scopeRules(node);
          }
        });
      };
      scopeRules(root);
    },
  };
}
