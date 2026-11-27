interface Parameter {
  type: "string" | "integer" | "number";
  description: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
}

function defineTool(name: string, description: string, properties: Record<string, Parameter>) {
  return {
    type: "function" as const,
    function: {
      name,
      description,
      parameters: { type: "object" as const, properties, required: Object.keys(properties) },
    },
  };
}

const OPERATIONS = {
  "+": (a: number, b: number) => a + b,
  "-": (a: number, b: number) => a - b,
  "*": (a: number, b: number) => a * b,
  "/": (a: number, b: number) => a / b,
};

export const TOOLS = [
  defineTool("calculator", "Perform one arithmetic operation on two numbers. For a multi-step calculation, call this tool once per step and wait for the result before making the next call.", {
    a: { type: "number", description: "First operand, a number." },
    b: { type: "number", description: "Second operand, a number." },
    operator: { type: "string", enum: Object.keys(OPERATIONS), description: "One operator: +, -, *, or /." },
  }),
  defineTool("roll_dice", "Roll dice and sum their values.", {
    sides: { type: "integer", minimum: 2, maximum: 1000, description: "Number of sides per die." },
    count: { type: "integer", minimum: 1, maximum: 100, description: "Number of dice to roll." },
  }),
  defineTool("get_current_time", "Get the current local time in a timezone.", {
    timezone: { type: "string", description: "IANA timezone name, for example Asia/Tokyo." },
  }),
];

export type Tool = (typeof TOOLS)[number];
export type ToolResult = { result: number } | { rolls: number[]; total: number }
  | { time: string; timezone: string } | { error: string };

export function runTool(name: string, args: unknown, enabled = TOOLS): ToolResult {
  const tool = enabled.find((item) => item.function.name === name);
  if (!tool) return { error: `Unknown or disabled tool: ${name}` };
  if (!args || typeof args !== "object" || Array.isArray(args)) return { error: "Expected an arguments object." };

  const values = args as Record<string, unknown>;
  for (const [key, rule] of Object.entries(tool.function.parameters.properties)) {
    const value = Object.hasOwn(values, key) ? values[key] : undefined;
    if (rule.type === "string" && (typeof value !== "string" || !value.trim() || value.length > 512)) {
      return { error: `${key} must be a nonempty string of at most 512 characters.` };
    }
    if (rule.enum && !rule.enum.includes(value as string)) {
      return { error: `${key} must be one of: ${rule.enum.join(", ")}.` };
    }
    if (rule.type === "number" && (typeof value !== "number" || !Number.isFinite(value))) {
      return { error: `${key} must be a finite number.` };
    }
    if (rule.type === "integer" && (
      typeof value !== "number" || !Number.isInteger(value) ||
      value < (rule.minimum ?? -Infinity) || value > (rule.maximum ?? Infinity)
    )) {
      return { error: `${key} must be an integer from ${rule.minimum} to ${rule.maximum}.` };
    }
  }

  try {
    if (name === "calculator") {
      const { a, b, operator } = values as { a: number; b: number; operator: keyof typeof OPERATIONS };
      if (operator === "/" && b === 0) return { error: "Cannot divide by zero." };
      const result = OPERATIONS[operator](a, b);
      return Number.isFinite(result) ? { result } : { error: "Result is not finite." };
    }
    if (name === "roll_dice") {
      const rolls = Array.from({ length: values.count as number }, () => 1 + Math.floor(Math.random() * (values.sides as number)));
      return { rolls, total: rolls.reduce((sum, roll) => sum + roll, 0) };
    }
    const timezone = values.timezone as string;
    if (!/^[A-Za-z][A-Za-z0-9_.+-]*(?:\/[A-Za-z0-9_.+-]+)*$/.test(timezone)) {
      return { error: "Expected an IANA timezone name." };
    }
    const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date());
    return { time, timezone };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
