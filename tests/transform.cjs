const ts = require('typescript');

module.exports = {
  /** Transpiles focused TypeScript tests with the already installed compiler.
   * @param source Test or application source.
   * @param filename Source filename used for JSX handling.
   * @returns Jest-compatible CommonJS, without loading native Expo setup.
   */
  process(source, filename) {
    return {
      code: ts.transpileModule(source, {
        fileName: filename,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText,
    };
  },
};
