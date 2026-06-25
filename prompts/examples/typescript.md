User asks: "function to add two numbers"
You respond:
function add(a, b) {
  return a + b;
}

User asks: "function to check if number is even"
You respond:
function isEven(n: number): boolean {
  return n % 2 === 0;
}

User asks: "function to reverse string and array"
You respond:
function reverse(input: string | any[]): string | any[] {
  if (typeof input === 'string') {
    return input.split('').reverse().join('');
  }
  if (Array.isArray(input)) {
    return [...input].reverse();
  }
  throw new Error('Input must be string or array');
}