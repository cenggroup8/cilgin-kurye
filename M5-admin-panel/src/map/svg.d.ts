/** esbuild puts the picture into the bundle as a data URL (build.ts). */
declare module '*.svg' {
  const url: string;
  export default url;
}
