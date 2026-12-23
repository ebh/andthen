export function litColour(rgba: string, strength: number): `rgba(${string})` {
  const [red = "0", green = "0", blue = "0", alpha = "1"] = rgba.match(/[\d.]+/g) ?? [];

  return `rgba(${red}, ${green}, ${blue}, ${(Number(alpha) * strength).toFixed(3)})`;
}
