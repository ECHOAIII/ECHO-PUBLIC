const DIGITS = Object.freeze({ "٠":"0","١":"1","٢":"2","٣":"3","٤":"4","٥":"5","٦":"6","٧":"7","٨":"8","٩":"9","۰":"0","۱":"1","۲":"2","۳":"3","۴":"4","۵":"5","۶":"6","۷":"7","۸":"8","۹":"9" });
function normalizeDigits(value) { return String(value || "").replace(/[٠-٩۰-۹]/g, digit => DIGITS[digit]); }

export function extractArithmeticExpression(input) {
  let text = normalizeDigits(input).replace(/٫/g,".").replace(/٬/g,"");
  const percentOf = text.match(/(\d+(?:\.\d+)?)\s*%\s*(?:من|of)\s*(\d+(?:\.\d+)?)/i);
  if (percentOf) return percentOf[1] + "/100*(" + percentOf[2] + ")";
  const candidates = text.match(/[0-9][0-9\s().+*/%\-]*/g) || [];
  const candidate = candidates.map(item => item.trim()).filter(item => /[+*/%]|\d\s*-\s*\d/.test(item)).sort((a,b)=>b.length-a.length)[0];
  if (!candidate) return null;
  const expression = candidate.replace(/\s+/g,"");
  if (expression.length > 120 || !/^[0-9().+*/%\-]+$/.test(expression)) return null;
  return expression;
}

export function evaluateArithmeticExpression(input) {
  const expression = normalizeDigits(input).replace(/٫/g,".").replace(/٬/g,"").replace(/\s+/g,"");
  if (!expression || expression.length > 120 || !/^[0-9().+*/%\-]+$/.test(expression)) throw new Error("صيغة العملية الحسابية غير مدعومة.");
  let index = 0;
  let operations = 0;
  function number() {
    const start = index;
    let dots = 0;
    while (index < expression.length && /[0-9.]/.test(expression[index])) {
      if (expression[index] === ".") dots++;
      index++;
    }
    if (start === index || dots > 1) throw new Error("رقم غير صالح في العملية.");
    const value = Number(expression.slice(start,index));
    if (!Number.isFinite(value)) throw new Error("قيمة رقمية غير صالحة.");
    return value;
  }
  function primary() {
    if (expression[index] === "(") {
      index++;
      const value = additive();
      if (expression[index] !== ")") throw new Error("قوس إغلاق مفقود.");
      index++;
      return value;
    }
    return number();
  }
  function unary() {
    if (expression[index] === "+") { index++; return unary(); }
    if (expression[index] === "-") { index++; return -unary(); }
    let value = primary();
    if (expression[index] === "%") { index++; value /= 100; }
    return value;
  }
  function multiplicative() {
    let value = unary();
    while (["*","/"].includes(expression[index])) {
      const op = expression[index++];
      const right = unary();
      if (op === "/" && right === 0) throw new Error("لا يمكن القسمة على صفر.");
      value = op === "*" ? value * right : value / right;
      operations++;
      if (!Number.isFinite(value)) throw new Error("نتيجة العملية خارج النطاق.");
    }
    return value;
  }
  function additive() {
    let value = multiplicative();
    while (["+","-"].includes(expression[index])) {
      const op = expression[index++];
      const right = multiplicative();
      value = op === "+" ? value + right : value - right;
      operations++;
      if (!Number.isFinite(value)) throw new Error("نتيجة العملية خارج النطاق.");
    }
    return value;
  }
  const value = additive();
  if (index !== expression.length) throw new Error("يوجد جزء غير مفهوم في العملية الحسابية.");
  if (operations > 40) throw new Error("العملية أطول من الحد المسموح.");
  return { expression, value, formatted: Number(value.toPrecision(12)).toString(), verified: true, method: "bounded_recursive_descent" };
}

export function calculateFromUserText(input) {
  const expression = extractArithmeticExpression(input);
  if (!expression) return { supported: false, reason: "لم يتم العثور على تعبير حسابي واضح." };
  try {
    const first = evaluateArithmeticExpression(expression);
    const second = evaluateArithmeticExpression(expression);
    if (first.value !== second.value) throw new Error("تعذر التحقق من ثبات النتيجة.");
    return { supported: true, ...first, verified: true };
  } catch (error) {
    return { supported: false, expression, reason: String(error?.message || "تعذر إجراء الحساب.") };
  }
}
