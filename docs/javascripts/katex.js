// Render LaTeX math with KaTeX after each page load. arithmatex (generic) has
// already turned Markdown $…$ / $$…$$ into \(…\) / \[…\], so only those are
// delimiters here; a literal \$ in Markdown (e.g. \$1000) stays plain text.
document$.subscribe(({ body }) => {
  renderMathInElement(body, {
    delimiters: [
      { left: "\\(", right: "\\)", display: false },
      { left: "\\[", right: "\\]", display: true },
    ],
  });
});
