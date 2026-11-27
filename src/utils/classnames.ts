export default function cn(...classes: (string | false | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
