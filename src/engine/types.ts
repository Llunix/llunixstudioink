export interface Ink {
  id: string;
  /** Nombre visible, p. ej. "Rojo carmín (marca X)". */
  name: string;
  /** Color de la tinta pura aplicada en capa opaca, en hex (#rrggbb). Mejor si sale de una prueba en piel sintética. */
  hex: string;
  /** Fuerza tintórea relativa (1 = normal). La ajusta la calibración. */
  strength?: number;
}

export interface RecipeComponent {
  inkId: string;
  name: string;
  /** Porcentaje en volumen, entero; la suma da 100. */
  percent: number;
  /** Gotas sugeridas para el total elegido. */
  drops: number;
}

export type MatchQuality = 'muy cercano' | 'cercano' | 'aproximado' | 'lejano';

export interface Recipe {
  components: RecipeComponent[];
  totalDrops: number;
  /** Color previsto de la mezcla en gotas (lo que se debería ver), en hex. */
  predictedHex: string;
  /** Diferencia prevista con el color de referencia (OKLab ×100). */
  deltaE: number;
  quality: MatchQuality;
  /** Avisos específicos de esta receta (fuera de gama, muchas tintas, etc.). */
  warnings: string[];
}

export interface RecipeResult {
  targetHex: string;
  /** La mejor receta primero; hasta `alternatives` opciones distintas. */
  recipes: Recipe[];
  /** Aviso general que la interfaz debe mostrar siempre. */
  disclaimer: string;
}

export interface RecipeOptions {
  /** Máximo de tintas por receta (1-4). Por defecto 3. */
  maxInks?: number;
  /** Total de gotas. Si no se indica, se elige el menor (desde 10; hasta 120 en tonos muy claros) que conserve bien la proporción. */
  totalDrops?: number;
  /** Por debajo de esta proporción (0-1) una tinta se quita si apenas cambia el color. Por defecto 0.03. */
  minShare?: number;
  /** Número de recetas alternativas a devolver. Por defecto 3. */
  alternatives?: number;
}

/** Una prueba de mezcla sobre piel sintética, para calibrar. */
export interface SkinTest {
  /** Gotas (o partes) de cada tinta usadas en la prueba. */
  parts: { inkId: string; drops: number }[];
  /** Color medido de la prueba (foto con luz neutra o cuentagotas), en hex. */
  measuredHex: string;
}
