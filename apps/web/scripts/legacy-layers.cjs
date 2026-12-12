// iOS 15.0–15.3 discards entire @layer blocks, including Tailwind's layout
// utilities. Keep the normal cascade intact for browsers with layer support.
module.exports = () => ({
  postcssPlugin: "siq-legacy-layers",
  OnceExit(root, { AtRule }) {
    const fallback = new AtRule({ name: "supports", params: "not (color: revert-layer)" });
    for (const rule of root.nodes) {
      if (rule.type !== "atrule" || rule.name !== "layer" || !rule.nodes) continue;
      for (const node of rule.nodes) fallback.append(node.clone());
    }
    if (fallback.nodes?.length) root.prepend(fallback);
  },
});
module.exports.postcss = true;
