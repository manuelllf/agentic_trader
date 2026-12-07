const { withProjectBuildGradle } = require("expo/config-plugins");

const COMPOSE =
  "classpath(kotlinVersion ? \"org.jetbrains.kotlin:compose-compiler-gradle-plugin:$kotlinVersion\" : 'org.jetbrains.kotlin:compose-compiler-gradle-plugin')";

/**
 * Los widgets de Android (Glance) usan funciones @Composable: sin el plugin del compilador de Compose,
 * Kotlin no les pasa el Composer y el widget falla con NoSuchMethodError.
 */
module.exports = (config) =>
  withProjectBuildGradle(config, (mod) => {
    const contenido = mod.modResults.contents;
    if (contenido.includes("compose-compiler-gradle-plugin")) return mod;
    mod.modResults.contents = contenido.replace(
      /^(\s*)classpath\(.*kotlin-gradle-plugin.*\n/m,
      (linea, sangria) => `${linea}${sangria}${COMPOSE}\n`,
    );
    return mod;
  });
