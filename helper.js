/* Help bot: floating button + small chat. No server, no cost: it answers from a built-in guide of the app
   and, for "how am I doing" questions, from the person's own numbers (window.__helpState, set by app.js). */
(function () {
  'use strict';
  var CFG = window.HELP_CFG || {};
  var BRAND = CFG.brand || 'la app';
  function lang() { return (document.documentElement.lang || 'en').slice(0, 2) === 'es' ? 'es' : 'en'; }
  function L(en, es) { return lang() === 'es' ? es : en; }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ$%\s]/g, ' '); }
  function money(n) { return Math.round(n).toLocaleString(lang() === 'es' ? 'es-CO' : 'en-US') + ' COP'; }
  function hasRoute(r) { return !!document.querySelector('#nav a[data-r="' + r + '"]'); }
  function S() { var s = window.__helpState; return s && s.calc ? s : null; }

  /* keys: stems, Spanish and English, matched as substrings of the normalized question. */
  var KB = [
    { id: 'start', k: ['empez', 'comenz', 'primer', 'como uso', 'como funciona', 'para que sirve', 'que hace', 'start', 'begin', 'first', 'how do i use', 'how does it work', 'what is', 'what does'],
      en: 'Start in this order: 1) Setup: type your cash today, the income that is certain to arrive this month, and your fixed income. 2) Budget: check that your monthly costs are right. 3) Dashboard: it tells you how much is left at month-end and whether you can afford more. Then use Decide before every purchase and Log to write down what you spend.',
      es: 'Empieza en este orden: 1) Ajustes: escribe tu plata de hoy, el ingreso que es seguro este mes y tu ingreso fijo. 2) Presupuesto: revisa que tus gastos del mes estén bien. 3) Panel: te dice cuánto queda a fin de mes y si puedes gastar más. Luego usa Decidir antes de cada compra y Registro para anotar lo que gastas.', go: 'setup', goEn: 'Open Setup', goEs: 'Abrir Ajustes' },
    { id: 'panel', k: ['panel', 'dashboard', 'disponible', 'available', 'fin de mes', 'month-end', 'month end', 'que significa', 'what does available'],
      en: 'The Dashboard shows "Available at month-end": the cash you have today, plus the income that is still certain to arrive, minus the bills still to pay, the seasonal costs, the purchases you approved and the reserve. If it is positive you are fine this month; if it is negative, something has to move or be cut.',
      es: 'El Panel muestra "Disponible a fin de mes": la plata que tienes hoy, más el ingreso que todavía es seguro que llega, menos las cuentas que faltan por pagar, los gastos de temporada, las compras que aprobaste y la reserva. Si es positivo vas bien este mes; si es negativo, hay que mover o recortar algo.', go: 'panel', goEn: 'Open the Dashboard', goEs: 'Abrir el Panel' },
    { id: 'income', k: ['ingreso', 'sueldo', 'salario', 'comision', 'plata que entra', 'income', 'salary', 'commission', 'pay', 'earn', 'euros', 'euro', 'dolares', 'dolar', 'usd', 'eur', 'moneda', 'currency'],
      en: 'All income goes in Setup. "Fixed income (per month)" is for steady pay: type a name, the currency (COP, USD or EUR) and the amount. The commission scenarios below it are for variable pay. "Income CONFIRMED still to arrive this month" is only for money that is certain this month. Change a fixed income and it counts from next month on; this month only counts the confirmed field.',
      es: 'Todo el ingreso va en Ajustes. "Ingreso fijo (por mes)" es para pagos estables: escribe un nombre, la moneda (COP, USD o EUR) y el monto. Los escenarios de comisión de abajo son para el pago variable. "Ingreso CONFIRMADO que aún llega este mes" es solo para plata segura de este mes. Si cambias un ingreso fijo, cuenta desde el mes que viene; este mes solo cuenta el campo de confirmado.', go: 'setup', goEn: 'Open Setup', goEs: 'Abrir Ajustes' },
    { id: 'cash', k: ['plata de hoy', 'plata que tengo', 'tengo hoy', 'saldo', 'caja', 'cash', 'balance', 'money today', 'money i have', 'bank', 'banco', 'cuentas bancarias'],
      en: 'Your cash today goes in Setup, under "Money today": type the total you have across all accounts and press "Set cash to this". Update it whenever you check your bank balance, so the Dashboard stays real.',
      es: 'Tu plata de hoy va en Ajustes, en "Dinero hoy": escribe el total que tienes en todas tus cuentas y pulsa "Fijar el efectivo en esto". Actualízalo cada vez que mires tu saldo del banco, para que el Panel sea real.', go: 'setup', goEn: 'Open Setup', goEs: 'Abrir Ajustes' },
    { id: 'budget', k: ['presupuesto', 'gasto fijo', 'gastos fijos', 'mis gastos', 'agregar gasto', 'anadir gasto', 'costo', 'costos', 'arriendo', 'budget', 'monthly cost', 'add a cost', 'add cost', 'bills', 'rent', 'subscription', 'suscripcion'],
      en: 'Monthly costs live in Budget, grouped by who or what they belong to. Pick the group at the top, press "+ Add a cost", and fill in the name, currency, monthly amount and tier. You can type 650k or 1.5M instead of the full number. For a cost that varies (energy, gasoline), fill Low and High and the cost level in Setup picks one.',
      es: 'Los gastos del mes viven en Presupuesto, agrupados por a quién o a qué pertenecen. Elige el grupo arriba, pulsa "+ Agregar un gasto" y llena el nombre, la moneda, el monto mensual y el nivel. Puedes escribir 650k o 1.5M en vez del número completo. Para un gasto que varía (energía, gasolina), llena Bajo y Alto y el nivel de costos en Ajustes escoge uno.', go: 'budget', goEn: 'Open Budget', goEs: 'Abrir Presupuesto' },
    { id: 'tier', k: ['nivel', 'tier', 'esencial', 'essential', 'flexible', 'discrecional', 'discretionary', 'protegido', 'protected', 'recorte', 'recortar', 'cut %', 'cut'],
      en: 'Each cost has a tier: Essential and Family-protected are not cut; Flexible and Discretionary are where the savings plan proposes cuts (the default percentages are in Setup). Change the tier of a line in Budget and its suggested saving changes.',
      es: 'Cada gasto tiene un nivel: Esencial y Protegido por la familia no se recortan; Flexible y Discrecional son donde el plan de ahorro propone recortes (los porcentajes por defecto están en Ajustes). Cambia el nivel de una línea en Presupuesto y cambia el ahorro sugerido.', go: 'budget', goEn: 'Open Budget', goEs: 'Abrir Presupuesto' },
    { id: 'rule', k: ['regla', 'doble', '2x', '2 x', 'rule', 'double', 'twice', 'por que no puedo', 'why can', 'puedo comprar', 'can i buy', 'puedo gastar', 'can i afford', 'afford'],
      en: 'The rule: you only buy something if, after paying for it, you still have at least 2 times its cost in cash at month-end (you can change the multiple in Setup). To test a purchase, go to Decide, add it with its cost and month, and read the verdict: Yes, Wait or No.',
      es: 'La regla: solo compras algo si, después de pagarlo, todavía te quedan al menos 2 veces su costo en caja a fin de mes (puedes cambiar el múltiplo en Ajustes). Para probar una compra, ve a Decidir, agrégala con su costo y mes, y lee el veredicto: Sí, Esperar o No.', go: 'decide', goEn: 'Open Decide', goEs: 'Abrir Decidir', data: 'afford' },
    { id: 'decide', k: ['decidir', 'decide', 'compra', 'comprar', 'purchase', 'buy', 'veredicto', 'verdict', 'frenos', 'aprobar', 'approve', 'pendiente', 'pending'],
      en: 'In Decide you add a purchase (name, cost, month) and the app gives a verdict. Only purchases whose Final verdict is "Yes" are subtracted from your cash; "Pending" ones are shown but not counted. Set the month to when you will actually pay, so it lands in the right month.',
      es: 'En Decidir agregas una compra (nombre, costo, mes) y la app da un veredicto. Solo las compras cuyo Veredicto final es "Sí" se restan de tu caja; las "Pendiente" se muestran pero no se cuentan. Pon el mes en que de verdad vas a pagar, para que caiga en el mes correcto.', go: 'decide', goEn: 'Open Decide', goEs: 'Abrir Decidir' },
    { id: 'season', k: ['temporada', 'seasonal', 'imprevisto', 'sorpresa', 'surprise', 'navidad', 'christmas', 'regalo', 'gift', 'matricula', 'tuition', 'unico', 'una vez', 'one-time', 'one time', 'deuda', 'debt', 'debo', 'owe', 'prestamo', 'loan', 'cuota', 'abono', 'pagar a'],
      en: 'Anything that is not a monthly cost goes in Seasonal: gifts, school, a repair, a debt you are paying back in parts. Press "+ Add a line", type what it is, the month you will pay it, the amount, and leave "To pay". To pay a debt in parts, add one line per payment with its own month. Mark it "Paid" once paid.',
      es: 'Todo lo que no es un gasto mensual va en Temporada: regalos, colegio, un arreglo, una deuda que pagas en partes. Pulsa "+ Agregar una línea", escribe qué es, el mes en que lo pagas, el monto, y déjalo en "Por pagar". Para pagar una deuda en partes, agrega una línea por cada pago con su propio mes. Márcala "Pagado" cuando la pagues.', go: 'season', goEn: 'Open Seasonal', goEs: 'Abrir Temporada' },
    { id: 'log', k: ['registro', 'registrar', 'anotar', 'apunt', 'gaste', 'log', 'record', 'track', 'spent', 'spending', 'expense', 'diario'],
      en: 'Write what you spend in Log, even small things: amount, what it was, and the date. Without it the app only guesses. Careful: if a Seasonal line is already marked "Paid", do not log it again here, or it counts twice.',
      es: 'Anota lo que gastas en Registro, incluso lo pequeño: monto, qué fue y la fecha. Sin eso la app solo adivina. Ojo: si una línea de Temporada ya está marcada "Pagado", no la anotes otra vez aquí, o cuenta doble.', go: 'log', goEn: 'Open Log', goEs: 'Abrir Registro' },
    { id: 'week', k: ['semana', 'semanal', 'week', 'weekly', 'review', 'revision'],
      en: 'Weekly is a short review: look at what you logged this week and compare it with the plan. Do it once a week, for five minutes, always on the same day.',
      es: 'Semana es una revisión corta: mira lo que anotaste en la semana y compáralo con el plan. Hazla una vez por semana, cinco minutos, siempre el mismo día.', go: 'week', goEn: 'Open Weekly', goEs: 'Abrir Semana' },
    { id: 'goals', k: ['meta', 'metas', 'objetivo', 'goal', 'goals', 'tarea', 'tareas', 'task', 'tasks', 'ahorrar para', 'save for', 'sueno'],
      en: 'Goals is your personal space: your own goals (what you want to save for) and tasks (things to do with money). They are private to you.',
      es: 'Metas es tu espacio personal: tus metas (para qué quieres ahorrar) y tareas (cosas por hacer con la plata). Son privadas, solo tuyas.', go: 'me', goEn: 'Open Goals', goEs: 'Abrir Metas' },
    { id: 'plan', k: ['ahorro', 'ahorrar', 'ahorre', 'save', 'saving', 'plan de ahorro', 'savings', 'save money', 'saving plan', 'emergencia', 'emergency', 'colchon', 'cushion', 'recomend', 'recommend', 'consejo', 'advice', 'mejorar', 'improve', 'sobra', 'left over'],
      en: 'To save: on the Dashboard press "Propose a savings plan". It suggests cuts only in Flexible and Discretionary costs, never in Essentials. Half of what is left over each month (you choose the percentage in Setup) should go to a separate emergency account. The 3% cushion in Seasonal sets money aside for surprises.',
      es: 'Para ahorrar: en el Panel pulsa "Proponer plan de ahorro". Sugiere recortes solo en gastos Flexibles y Discrecionales, nunca en los Esenciales. La mitad de lo que sobra cada mes (el porcentaje lo eliges en Ajustes) debería ir a una cuenta de emergencia aparte. El colchón del 3% en Temporada aparta plata para sorpresas.', go: 'panel', goEn: 'Open the Dashboard', goEs: 'Abrir el Panel', data: 'status' },
    { id: 'negative', k: ['negativo', 'negative', 'no cuadra', 'doesnt add up', 'rojo', 'red', 'falta', 'short', 'enero sale', 'sale mal', 'no alcanza', 'not enough', 'deficit'],
      en: 'If a month comes out negative, you have three levers: 1) move a Seasonal line or an approved purchase to a later month, 2) apply the cuts from the savings plan, 3) check that your confirmed income and fixed income are complete. Do not delete costs that are real; the app is only useful if the numbers are honest.',
      es: 'Si un mes sale negativo, tienes tres palancas: 1) pasar una línea de Temporada o una compra aprobada a un mes posterior, 2) aplicar los recortes del plan de ahorro, 3) revisar que tu ingreso confirmado y tu ingreso fijo estén completos. No borres gastos que sí son reales; la app solo sirve si los números son honestos.', go: 'panel', goEn: 'Open the Dashboard', goEs: 'Abrir el Panel', data: 'status' },
    { id: 'reserve', k: ['reserva', 'reserve', 'intocable', 'untouchable'],
      en: 'The reserve is money you never count as spendable. Set it in Setup, "Untouchable reserve". It is subtracted from your Available.',
      es: 'La reserva es plata que nunca cuentas como disponible. Se pone en Ajustes, "Reserva intocable". Se resta de tu Disponible.', go: 'setup', goEn: 'Open Setup', goEs: 'Abrir Ajustes' },
    { id: 'rates', k: ['tasa', 'cambio', 'exchange', 'rate', 'tipo de cambio', 'trm', 'margen', 'margin'],
      en: 'Exchange rates are read from the web every time you open the app, so you cannot edit them. The "Safety margin" in Setup lowers income and raises costs a little to protect you from rate swings; you can turn it off.',
      es: 'Las tasas de cambio se leen de internet cada vez que abres la app, por eso no se editan. El "Margen de seguridad" en Ajustes baja un poco el ingreso y sube un poco los costos para protegerte de los vaivenes; puedes apagarlo.', go: 'setup', goEn: 'Open Setup', goEs: 'Abrir Ajustes' },
    { id: 'photo', k: ['foto', 'photo', 'cara', 'face', 'familia', 'family', 'apellido', 'nombre de la familia', 'perfil', 'profile', 'imagen', 'picture'],
      en: CFG.family ? 'Tap your name at the top right and open "My family": there you set the family name and the names of the people and the pet. To put a real photo, tap each face in the picture on the Dashboard.' : 'To put a real photo, tap each face in the family picture on the Dashboard, or tap your name at the top right and choose "Change my photo".',
      es: CFG.family ? 'Toca tu nombre arriba a la derecha y abre "Mi familia": ahí pones el apellido y los nombres de las personas y la mascota. Para poner una foto real, toca cada cara del dibujo en el Panel.' : 'Para poner una foto real, toca cada cara del dibujo de la familia en el Panel, o toca tu nombre arriba a la derecha y elige "Cambiar mi foto".', go: 'panel', goEn: 'Open the Dashboard', goEs: 'Abrir el Panel' },
    { id: 'account', k: ['clave', 'contrasena', 'password', 'correo', 'email', 'cuenta', 'account', 'entrar', 'login', 'log in', 'sign in', 'salir', 'sign out', 'olvide', 'forgot', 'cambiar mi'],
      en: 'Tap your name at the top right to open "My account": you can change your password, ask for a reset link by email, or change the email you sign in with. "Sign out" is the button at the top right. If you forgot your password, use "Email me a link to reset it".',
      es: 'Toca tu nombre arriba a la derecha para abrir "Mi cuenta": puedes cambiar tu clave, pedir un enlace por correo para reiniciarla, o cambiar el correo con el que entras. "Salir" es el botón de arriba a la derecha. Si olvidaste tu clave, usa "Enviarme un correo para cambiarla".' },
    { id: 'backup', k: ['exportar', 'export', 'respaldo', 'backup', 'excel', 'descargar', 'download', 'importar', 'import', 'copia', 'mover mis datos', 'move my data'],
      en: 'Setup has "Download Excel copy", and "My account" has "Export my data to a file" and "Import my data from a file". Use them to keep a backup or to move everything to another account.',
      es: 'Ajustes tiene "Descargar copia en Excel", y "Mi cuenta" tiene "Exportar mis datos a un archivo" e "Importar mis datos desde un archivo". Úsalos para guardar un respaldo o pasar todo a otra cuenta.', go: 'setup', goEn: 'Open Setup', goEs: 'Abrir Ajustes' },
    { id: 'privacy', k: ['privad', 'private', 'privacy', 'quien ve', 'who sees', 'who can see', 'seguro', 'secure', 'safe', 'mis datos', 'my data'],
      en: 'Your numbers are private to your account. Nobody else can read them, not even another person who uses the app. Your data is saved on the server as you type, so it is the same on your phone and your computer.',
      es: 'Tus números son privados de tu cuenta. Nadie más puede leerlos, ni siquiera otra persona que use la app. Tus datos se guardan en el servidor mientras escribes, así que son los mismos en tu celular y en tu computador.' },
    { id: 'members', k: ['miembro', 'members', 'invit', 'retir', 'remove', 'sacar a', 'eliminar a', 'borrar a', 'quitar a', 'agregar a alguien', 'add someone', 'esposa', 'hijo', 'wife', 'husband', 'son', 'daughter'],
      en: 'The owner invites people from Members: type their name and email, press Invite, and tell them to open the site and press "Create account" with that same email. To remove someone, use the ✕ next to their name (press twice). Each person has their own private space.',
      es: 'El dueño invita desde Miembros: escribe su nombre y correo, pulsa Invitar, y dile que abra el sitio y pulse "Crear cuenta" con ese mismo correo. Para retirar a alguien, usa la ✕ junto a su nombre (dos veces). Cada persona tiene su propio espacio privado.', go: 'members', goEn: 'Open Members', goEs: 'Abrir Miembros', needRoute: 'members' },
    { id: 'lang', k: ['idioma', 'language', 'ingles', 'espanol', 'english', 'spanish', 'traducir'],
      en: 'The button "EN · es" at the top right switches the app between English and Spanish.',
      es: 'El botón "ES · en" arriba a la derecha cambia la app entre español e inglés.' },
    { id: 'mobile', k: ['celular', 'telefono', 'movil', 'phone', 'mobile', 'iphone', 'android', 'instalar', 'install', 'pantalla de inicio', 'home screen'],
      en: 'Open the site in your phone browser and sign in. To keep it one tap away, use your browser menu and choose "Add to Home Screen".',
      es: 'Abre el sitio en el navegador de tu celular y entra. Para tenerlo a un toque, usa el menú del navegador y elige "Agregar a pantalla de inicio".' }
  ];

  var CHIPS = [
    { en: 'Where do I put my income?', es: '¿Dónde pongo mi ingreso?' },
    { en: 'How am I doing this month?', es: '¿Cómo voy este mes?' },
    { en: 'Can I afford a purchase?', es: '¿Puedo comprar algo?' },
    { en: 'Where do I put a debt or a gift?', es: '¿Dónde pongo una deuda o un regalo?' },
    { en: 'How do I save?', es: '¿Cómo ahorro?' }
  ];

  function dataAnswer(kind) {
    var s = S(); if (!s) return '';
    var c = s.calc, out = [];
    if (typeof c.available === 'number') out.push(L('Right now your Available at month-end is ', 'Ahora mismo tu Disponible a fin de mes es ') + money(c.available) + '.');
    if (typeof c.maxPurchase === 'number' && kind === 'afford') out.push(L('The biggest one-time purchase you can approve today and still pass the rule is ', 'La compra única más grande que puedes aprobar hoy y aun así pasar la regla es ') + money(Math.max(0, c.maxPurchase)) + '.');
    if (kind === 'status' && typeof c.available === 'number') {
      out.push(c.available >= 0 ? L('You are on the right side this month.', 'Este mes vas por el lado bueno.') : L('This month is short. Move a purchase or a Seasonal line to a later month, or apply the savings plan.', 'Este mes falta plata. Pasa una compra o una línea de Temporada a un mes posterior, o aplica el plan de ahorro.'));
    }
    return out.join(' ');
  }

  function find(q) {
    var n = ' ' + norm(q) + ' ', best = null, bs = 0;
    if (/(como voy|how am i|how are we|como vamos|estado|status|resumen|summary)/.test(n)) return { e: { id: 'status', en: '', es: '', go: 'panel', goEn: 'Open the Dashboard', goEs: 'Abrir el Panel', data: 'status' } };
    KB.forEach(function (e) {
      if (e.needRoute && !hasRoute(e.needRoute)) return;
      var sc = 0; e.k.forEach(function (k) { if (n.indexOf(norm(k)) >= 0) sc += k.length > 4 ? 2 : 1; });
      if (sc > bs) { bs = sc; best = e; }
    });
    return best ? { e: best } : null;
  }

  var root, panel, msgs, input, chipsBox, btn, open = false;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function say(text, who, goRoute, goLabel, actions) {
    var m = el('div', 'hp-m ' + who); m.append(el('div', 'hp-t', text));
    if (actions && actions.length) { var ab = el('div', 'hp-acts'); actions.forEach(function (a) { var g = el('button', 'hp-go' + (a.main ? ' main' : ''), a.label); g.type = 'button'; g.addEventListener('click', function () { ab.querySelectorAll('button').forEach(function (x) { x.disabled = true; }); a.fn(); }); ab.append(g); }); m.append(ab); }
    if (goRoute && hasRoute(goRoute)) { var g = el('button', 'hp-go', goLabel + ' →'); g.type = 'button'; g.addEventListener('click', function () { location.hash = '#' + goRoute; if (window.innerWidth < 700) toggle(false); }); m.append(g); }
    msgs.append(m); msgs.scrollTop = msgs.scrollHeight;
  }
  var pendingBuy = null;
  function sgn(n) { return (n < 0 ? '−' : '') + money(Math.abs(n)); }
  function buyIntent(q) {
    var P = window.__pm, n = norm(q); if (!P || !S()) return null;
    if (!/(compr|cuesta|cuestan|vale |valen|precio|cost|price|buy|quiero|encontr|found|me da|alcanza|afford|puedo|permit)/.test(n)) return null;
    var cost = P.quickAmt(q); if (!(cost >= 1000)) return null;
    return { cost: cost, name: P.buyName(q) };
  }
  function answerBuy(b) {
    var P = window.__pm, r = P.evalBuy(b.cost); if (!r) return false;
    var t = [];
    if (r.ok) t.push(L('Yes, you can afford it. ', 'Sí, te da. ') + b.name + ' ' + L('costs', 'cuesta') + ' ' + money(b.cost) + '.');
    else t.push(L('Not right now. ', 'Ahora no te da. ') + (r.withinRule ? L('It would leave ' + r.curName + ' short by ' + money(-r.endNow) + '.', 'Dejaría ' + r.curName + ' con ' + money(-r.endNow) + ' de falta.') : L('It is above the most you can approve today (' + money(r.maxPurchase) + ').', 'Pasa lo máximo que puedes aprobar hoy (' + money(r.maxPurchase) + ').')));
    t.push(L('If you buy it today: ' + r.curName + ' ends with ' + sgn(r.endNow) + ', and you keep ' + sgn(r.todayNow) + ' today.', 'Si la compras hoy: ' + r.curName + ' cierra con ' + sgn(r.endNow) + ', y hoy te quedarían ' + sgn(r.todayNow) + '.'));
    t.push(L('If you leave it for ' + r.nextName + ': ' + r.curName + ' stays at ' + sgn(r.endCur) + ' and ' + r.nextName + ' goes from ' + sgn(r.nextNet) + ' to ' + sgn(r.nextAfter) + '.', 'Si la dejas para ' + r.nextName + ': ' + r.curName + ' se queda en ' + sgn(r.endCur) + ' y ' + r.nextName + ' pasa de ' + sgn(r.nextNet) + ' a ' + sgn(r.nextAfter) + '.'));
    if (r.limitLeft != null) t.push(L('Careful: your monthly spending limit only has ' + money(r.limitLeft) + ' left, so it would be blocked today.', 'Ojo: a tu límite de gasto del mes solo le quedan ' + money(r.limitLeft) + ', así que hoy se bloquearía.'));
    t.push(L('What do you want to do?', '¿Qué quieres hacer?'));
    pendingBuy = b;
    say(t.join('\n\n'), 'bot', null, null, [
      { label: r.ok ? L('Register it now', 'Registrarla ahora') : L('Register it anyway', 'Registrarla igual'), main: r.ok, fn: function () { doBuyNow(b); } },
      { label: L('Leave it for ' + r.nextName, 'Dejarla para ' + r.nextName), main: !r.ok, fn: function () { doBuyLater(b, r); } },
      { label: L('No', 'No'), fn: function () { doBuyNo(); } }
    ]);
    return true;
  }
  function doBuyNow(b) { pendingBuy = null; if (window.__pm.buyNow(b.name, b.cost)) say(L('Done. I registered ' + b.name + ' for ' + money(b.cost) + ' as spending. Your balances update now.', 'Listo. Registré ' + b.name + ' por ' + money(b.cost) + ' como gasto. Tus balances se actualizan ahora.'), 'bot'); else say(L('I did not register it: your monthly spending limit does not allow it.', 'No la registré: tu límite de gasto del mes no lo permite.'), 'bot'); }
  function doBuyLater(b, r) { pendingBuy = null; window.__pm.buyLater(b.name, b.cost); say(L('Done. I added ' + b.name + ' (' + money(b.cost) + ') to ' + r.nextName + '. You can see it in the Months tab.', 'Listo. Anoté ' + b.name + ' (' + money(b.cost) + ') en ' + r.nextName + '. La ves en la pestaña Meses.'), 'bot'); }
  function doBuyNo() { pendingBuy = null; say(L('OK, I did not register anything.', 'Listo, no registré nada.'), 'bot'); }
  function buyReply(q) {
    var n = norm(q).trim(); if (!pendingBuy) return false;
    var b = pendingBuy, r = window.__pm.evalBuy(b.cost);
    if (/^(no|nop|nope|cancela|cancelar|cancel|mejor no)(\s|$)/.test(n)) { doBuyNo(); return true; }
    if (/(proximo mes|mes que viene|mes siguiente|despues|luego|later|next month|dejala|dejarla)/.test(n) && r) { doBuyLater(b, r); return true; }
    if (/^(si|sii|yes|claro|dale|ok|okay|registr|ahora|ya|now|hazlo|listo)(\s|$)/.test(n)) { doBuyNow(b); return true; }
    return false;
  }
  function ask(q) {
    q = (q || '').trim(); if (!q) return;
    say(q, 'me'); input.value = '';
    if (buyReply(q)) return;
    var bi = buyIntent(q); if (bi && answerBuy(bi)) { renderChips(); return; }
    var r = find(q);
    if (!r) { say(L('I did not find that in the guide. Try with other words, like "income", "budget", "purchase", "debt", "save" or "password". Or tap one of the questions below.', 'No encontré eso en la guía. Prueba con otras palabras, como "ingreso", "presupuesto", "compra", "deuda", "ahorrar" o "clave". O toca una de las preguntas de abajo.'), 'bot'); renderChips(); return; }
    var e = r.e, txt = L(e.en, e.es), d = e.data ? dataAnswer(e.data) : '';
    say([d, txt].filter(Boolean).join('\n\n'), 'bot', e.go, L(e.goEn, e.goEs));
    renderChips();
  }
  function renderChips() {
    chipsBox.replaceChildren();
    CHIPS.forEach(function (c) { var b = el('button', 'hp-chip', L(c.en, c.es)); b.type = 'button'; b.addEventListener('click', function () { ask(L(c.en, c.es)); }); chipsBox.append(b); });
  }
  function toggle(v) {
    open = v == null ? !open : v; panel.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { if (!msgs.childNodes.length) { say(L('Hi! I am the help for ' + BRAND + '. Ask me how to use it, where to put something, or what to do with your numbers.', '¡Hola! Soy la ayuda de ' + BRAND + '. Pregúntame cómo se usa, dónde poner algo o qué hacer con tus números.'), 'bot'); renderChips(); } setTimeout(function () { input.focus(); }, 50); }
  }
  function css() {
    var s = el('style'); s.textContent = [
      '.hp-btn{position:fixed;right:16px;bottom:16px;width:52px;height:52px;border-radius:50%;border:0;background:var(--accent,#C4492A);color:var(--accent-ink,#fff);font:700 24px/1 var(--sans,system-ui);cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3);z-index:40}',
      '.hp-btn:focus-visible,.hp-go:focus-visible,.hp-chip:focus-visible,.hp-send:focus-visible{outline:3px solid var(--ink,#000);outline-offset:2px}',
      '.hp-panel{position:fixed;right:16px;bottom:78px;width:360px;max-width:calc(100vw - 32px);height:min(560px,calc(100vh - 110px));display:flex;flex-direction:column;background:var(--surface,#fff);color:var(--ink,#222);border:1px solid var(--line,#ddd);border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.35);z-index:41;overflow:hidden;font-family:var(--sans,system-ui)}',
      '.hp-panel[hidden]{display:none}',
      '.hp-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--line,#ddd);font-weight:700}',
      '.hp-x{background:none;border:0;color:var(--muted,#666);font-size:20px;cursor:pointer;line-height:1;padding:2px 6px}',
      '.hp-msgs{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px}',
      '.hp-m{max-width:88%;display:flex;flex-direction:column;gap:6px}.hp-m.me{align-self:flex-end}.hp-m.bot{align-self:flex-start}',
      '.hp-t{padding:9px 12px;border-radius:12px;font-size:14px;line-height:1.45;white-space:pre-wrap}',
      '.hp-m.bot .hp-t{background:var(--field,#f4eeea);border:1px solid var(--line,#ddd)}.hp-m.me .hp-t{background:var(--accent,#C4492A);color:var(--accent-ink,#fff)}',
      '.hp-go{align-self:flex-start;background:none;border:1px solid var(--accent,#C4492A);color:var(--accent,#C4492A);border-radius:8px;padding:6px 10px;font-weight:600;cursor:pointer;font-size:13px}',
      '.hp-acts{display:flex;flex-wrap:wrap;gap:6px}.hp-go.main{background:var(--accent,#C4492A);color:var(--accent-ink,#fff)}.hp-go:disabled{opacity:.5;cursor:default}',
      '.hp-mic{min-width:44px;background:var(--field,#f4eeea);border:1px solid var(--line,#ddd);border-radius:8px;font-size:20px;cursor:pointer;color:var(--ink,#222)}.hp-mic[aria-pressed=true]{background:#c0392b;color:#fff;animation:hpp 1s infinite}@keyframes hpp{50%{opacity:.6}}',
      '.hp-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 8px}',
      '.hp-chip{background:var(--field,#f4eeea);border:1px solid var(--line,#ddd);color:var(--ink,#222);border-radius:999px;padding:6px 10px;font-size:12.5px;cursor:pointer}',
      '.hp-form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--line,#ddd)}',
      '.hp-in{flex:1;min-width:0;padding:9px 10px;border-radius:8px;border:1px solid var(--line,#ddd);background:var(--field,#fff);color:var(--ink,#222);font:inherit;font-size:14px}',
      '.hp-send{background:var(--accent,#C4492A);color:var(--accent-ink,#fff);border:0;border-radius:8px;padding:0 14px;font-weight:700;cursor:pointer}',
      'body.signed-out .hp-btn,body.signed-out .hp-panel{display:none}',
      '@media (max-width:520px){.hp-panel{right:8px;left:8px;width:auto;max-width:none;bottom:74px}}'
    ].join('\n'); document.head.append(s);
  }
  function build() {
    css();
    btn = el('button', 'hp-btn', '?'); btn.type = 'button'; btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
    panel = el('div', 'hp-panel'); panel.hidden = true; panel.setAttribute('role', 'dialog');
    var head = el('div', 'hp-head'), title = el('span', null, ''), x = el('button', 'hp-x', '✕'); x.type = 'button';
    head.append(title, x);
    msgs = el('div', 'hp-msgs'); msgs.setAttribute('aria-live', 'polite');
    chipsBox = el('div', 'hp-chips');
    var form = el('form', 'hp-form'); input = el('input', 'hp-in'); input.type = 'text'; input.maxLength = 200;
    var send = el('button', 'hp-send'); send.type = 'submit';
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition, mic = null;
    if (SR) {
      mic = el('button', 'hp-mic', '🎙'); mic.type = 'button'; mic.setAttribute('aria-pressed', 'false');
      var rec = null, finalT = '';
      mic.addEventListener('click', function () {
        if (mic.getAttribute('aria-pressed') === 'true') { try { rec.stop(); } catch (e) { } return; }
        try {
          rec = new SR(); rec.lang = lang() === 'es' ? 'es-CO' : 'en-US'; rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false; finalT = '';
          rec.onstart = function () { mic.setAttribute('aria-pressed', 'true'); input.placeholder = L('Listening…', 'Escuchando…'); };
          rec.onresult = function (e) { var t = ''; for (var i = 0; i < e.results.length; i++) { t += e.results[i][0].transcript; if (e.results[i].isFinal) finalT = t; } input.value = t; };
          rec.onend = function () { mic.setAttribute('aria-pressed', 'false'); labels(); var t = (finalT || input.value || '').trim(); if (t) ask(t); };
          rec.onerror = function (e) { mic.setAttribute('aria-pressed', 'false'); labels(); if (e && (e.error === 'not-allowed' || e.error === 'service-not-allowed')) say(L('The microphone is blocked. Allow it in your browser settings for this site and try again.', 'El micrófono está bloqueado. Permítelo en los ajustes del navegador para este sitio y vuelve a intentar.'), 'bot'); else if (e && e.error === 'no-speech') say(L('I did not hear anything. Tap the microphone and speak.', 'No escuché nada. Toca el micrófono y habla.'), 'bot'); };
          rec.start();
        } catch (e) { mic.setAttribute('aria-pressed', 'false'); }
      });
    }
    if (mic) form.append(input, mic, send); else form.append(input, send);
    form.setAttribute('data-x', '1'); panel.append(head, msgs, chipsBox, form); document.body.append(btn, panel);
    function labels() {
      var t = L('Help', 'Ayuda'); title.textContent = t; btn.setAttribute('aria-label', t); panel.setAttribute('aria-label', t); x.setAttribute('aria-label', L('Close', 'Cerrar'));
      input.placeholder = L('Ask how to use ' + BRAND + '…', 'Pregunta cómo usar ' + BRAND + '…'); input.setAttribute('aria-label', input.placeholder); send.textContent = L('Ask', 'Preguntar'); if (mic) mic.setAttribute('aria-label', L('Speak', 'Hablar'));
    }
    labels(); new MutationObserver(function () { labels(); if (open) renderChips(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    btn.addEventListener('click', function () { toggle(); }); x.addEventListener('click', function () { toggle(false); });
    form.addEventListener('submit', function (ev) { ev.preventDefault(); ask(input.value); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && open) { toggle(false); btn.focus(); } });
  }
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
})();
