// Vite's ?raw imports: the file's text.
declare module "*?raw" {
  const text: string;
  export default text;
}

// Vite's import.meta.glob, eager: each matched file's default export by its path.
interface ImportMeta {
  glob<T>(pattern: string, options: { eager: true; import: "default" }): Record<string, T>;
}
