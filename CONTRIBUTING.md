# Contribuir a MathPad

¡Gracias por ayudar! Formas de colaborar:

- **Reportar errores** en [Issues](../../issues): adjunte la hoja (`.mpad`/`.mcdx`) si puede, qué esperaba y qué obtuvo.
- **Proponer mejoras** o plantillas de cálculo (otras normas, otros elementos).
- **Enviar código** con un Pull Request.

## Antes de enviar código
1. Compile según [docs/compilar.md](docs/compilar.md).
2. Pruebe en la ventana real (`MathPad.exe --selftest`) o con el servidor de desarrollo (`--serve`).
3. Si toca el motor de cálculo o la traducción, ejecute la batería `tools/engine_tests` (requiere Mathcad)
   o describa en el PR cómo lo verificó.
4. Lea [CLAUDE.md](CLAUDE.md): documenta la arquitectura y las trampas ya encontradas.
5. Un cambio por PR, con mensaje claro.

## Reglas
- **No incluya código ni archivos de Mathcad o PTC.** MathPad es una implementación propia; para
  pruebas de compatibilidad, use hojas suyas.
- Los cambios a `calcpad-src/` se anotan en CLAUDE.md (sección «Cambios hechos al motor de Calcpad»).
- Al contribuir acepta que su aporte se publique bajo la licencia MIT del proyecto.
