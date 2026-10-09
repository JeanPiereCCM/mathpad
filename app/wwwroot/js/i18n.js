// Mensajes del motor (Calcpad, en inglés) -> español.
const RULES = [
  [/Undefined variable or units: "(.+?)"\.?/, 'Variable o unidad no definida: «$1».'],
  [/Variable '(.+?)' does not exist\.?/, 'La variable «$1» no está definida.'],
  [/Invalid function: "(.+?)"\.?/, 'Función no definida: «$1».'],
  [/Inconsistent units for "(.+?)" and "(.+?)"\.?/, 'Unidades incompatibles: «$1» y «$2».'],
  [/Inconsistent units/i, 'Unidades incompatibles.'],
  [/Function definition not allowed in solver or expression block\.?/, 'No se puede definir una función dentro de un bloque.'],
  [/Possibly infinite loop detected.*/, 'Posible bucle infinito.'],
  [/Missing left bracket.*/i, 'Falta un paréntesis de apertura.'],
  [/Missing right bracket.*/i, 'Falta un paréntesis de cierre.'],
  [/Division by zero.*/i, 'División entre cero.'],
  [/Invalid syntax.*/i, 'Expresión incompleta o mal escrita.'],
  [/Missing operand.*/i, 'Falta un operando (hay un recuadro vacío).'],
  [/Invalid character.*"(.+?)".*/i, 'Carácter no válido: «$1».'],
  [/Index out of range.*/i, 'Índice fuera de rango (ORIGIN = 0 o 1, en la pestaña Cálculo).'],
  [/No solution.*/i, 'No se encontró solución en el intervalo.'],
  [/Units expected.*/i, 'Se esperaba una unidad.'],
  [/The number of arguments.*|Invalid number of arguments.*/i, 'Número de argumentos incorrecto.'],
  [/Matrix dimensions.*|dimensions do not match.*/i, 'Las dimensiones de las matrices no coinciden.'],
  [/Scalar expected\.?/, 'Se esperaba un número, no un vector.'],
  [/Cannot evaluate.*/i, 'No se puede evaluar la expresión.'],
  [/Assignment.*not allowed.*/i, 'Aquí no se puede definir una variable.'],
  [/Counter must be a single variable name\.?/, 'La variable de la integral o sumatoria debe ser un solo nombre.'],
  [/The calculated units "(.+?)" are inconsistent with the target units "(.+?)"\.?/, 'El resultado está en «$1» y no se puede expresar en «$2».'],
  [/Root.*not found.*|bracket.*root.*/i, 'La raíz no está en el intervalo dado.']
];

export function spanishError(msg) {
  if (!msg) return 'Error.';
  for (const [re, es] of RULES) if (re.test(msg)) return msg.replace(re, es);
  return msg;
}
