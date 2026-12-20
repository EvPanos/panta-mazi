/* Panos's own starting numbers (loaded only if he presses the button on first login). */
window.PM_SEED = {
 "cfg": {
  "adj2": true,
  "billsPaid": 0,
  "buffer": 0.03,
  "cashAt": 0,
  "cashBase": 0,
  "confirmed": 7664832,
  "eur": 3579.8,
  "groupNames": {
   "eleni": {
    "en": "Eleni (optional)",
    "es": "Eleni (opcional)"
   },
   "house": {
    "en": "Household fixed expenses",
    "es": "Gastos fijos del hogar"
   },
   "isa": {
    "en": "Isa",
    "es": "Isa"
   },
   "life": {
    "en": "Lifestyle and trips",
    "es": "Estilo de vida y viajes"
   },
   "panos": {
    "en": "Panos (personal)",
    "es": "Panos (personal)"
   }
  },
  "incomeLines": [
   {
    "amt": 1500,
    "cur": "USD",
    "id": "n1",
    "name": {
     "en": "Base salary",
     "es": "Salario base"
    }
   },
   {
    "amt": 0,
    "cur": "EUR",
    "id": "n2",
    "name": {
     "en": "Eleni (optional)",
     "es": "Eleni (opcional)"
    }
   },
   {
    "amt": 300,
    "cur": "EUR",
    "id": "n3",
    "name": {
     "en": "Own",
     "es": "Propio"
    }
   }
  ],
  "level": "mid",
  "mult": 2,
  "reserve": 0,
  "scenario": 1,
  "scenarios": [
   {
    "avg": 0,
    "conv": 0,
    "id": "s1",
    "insp": 0,
    "name": {
     "en": "Base only",
     "es": "Solo base"
    },
    "pct": 0.0033
   },
   {
    "avg": 75000,
    "conv": 0.33,
    "id": "s2",
    "insp": 16,
    "name": {
     "en": "Minimum structured",
     "es": "Mínimo estructurado"
    },
    "pct": 0.0033
   },
   {
    "avg": 100000,
    "conv": 0.5,
    "id": "s3",
    "insp": 30,
    "name": {
     "en": "Current pace",
     "es": "Ritmo actual"
    },
    "pct": 0.0033
   }
  ],
  "tierCut": {
   "disc": 0.35,
   "ess": 0,
   "fam": 0,
   "flex": 0.15
  },
  "usd": 3193.68,
  "useBuffer": true
 },
 "decisions": [
  {
   "boughtAt": 0,
   "cost": 1100000,
   "cur": "COP",
   "id": "d01",
   "month": "2027-01",
   "name": {
    "en": "Brakes EHM (early January)",
    "es": "Frenos EHM (inicio de enero)"
   },
   "status": "plan",
   "type": "one"
  },
  {
   "boughtAt": 0,
   "cost": 1000000,
   "cur": "COP",
   "id": "d02",
   "month": "2027-01",
   "name": {
    "en": "Brakes EPQ (early January)",
    "es": "Frenos EPQ (inicio de enero)"
   },
   "status": "plan",
   "type": "one"
  },
  {
   "boughtAt": 0,
   "cost": 1165000,
   "cur": "COP",
   "id": "d03",
   "month": "2026-12",
   "name": {
    "en": "Sofa repair (balance of 2,330,000)",
    "es": "Arreglo del sofá (saldo de 2.330.000)"
   },
   "status": "plan",
   "type": "one"
  },
  {
   "boughtAt": 0,
   "cost": 200000,
   "cur": "COP",
   "id": "d04",
   "month": "2026-12",
   "name": {
    "en": "Nicholas's watch – payment due Dec 21",
    "es": "Reloj de Nicholas – pago del 21 de dic"
   },
   "status": "plan",
   "type": "one"
  },
  {
   "boughtAt": 0,
   "cost": 450000,
   "cur": "COP",
   "id": "d05",
   "month": "2026-12",
   "name": {
    "en": "Nicholas's watch – remainder due Dec 28",
    "es": "Reloj de Nicholas – resto del 28 de dic"
   },
   "status": "plan",
   "type": "one"
  },
  {
   "boughtAt": 0,
   "cost": 0,
   "cur": "COP",
   "id": "d06",
   "month": "2027-01",
   "name": {
    "en": "Severance for the 2 employees from last year (amount to be set)",
    "es": "Liquidación de los 2 empleados del año pasado (monto por definir)"
   },
   "outcome": "pending",
   "status": "plan",
   "type": "one"
  }
 ],
 "items": [
  {
   "amt": 390000,
   "cur": "COP",
   "cut": 0,
   "group": "house",
   "hi": null,
   "id": "i01",
   "lo": null,
   "name": {
    "en": "Admin Allegro 612, Medellín",
    "es": "Administración Allegro 612, Medellín"
   },
   "note": {
    "en": "Fixed building fee.",
    "es": "Cuota fija del edificio."
   },
   "order": 1,
   "tier": "ess"
  },
  {
   "amt": null,
   "cur": "COP",
   "cut": 0,
   "group": "house",
   "hi": 700000,
   "id": "i02",
   "lo": 600000,
   "name": {
    "en": "EPM (power & water)",
    "es": "EPM (energía y agua)"
   },
   "note": {
    "en": "Your range: 600–700k/month. Check consumption and stand-by loads.",
    "es": "Tu rango: 600–700 mil/mes. Revisa consumo y cargas en espera."
   },
   "order": 2,
   "tier": "ess"
  },
  {
   "amt": 160000,
   "cur": "COP",
   "cut": 0,
   "group": "house",
   "hi": null,
   "id": "i03",
   "lo": null,
   "name": {
    "en": "Movistar internet (Allegro)",
    "es": "Internet Movistar (Allegro)"
   },
   "note": {
    "en": "Ask for a retention discount once a year.",
    "es": "Pide un descuento de retención una vez al año."
   },
   "order": 3,
   "tier": "ess"
  },
  {
   "amt": null,
   "cur": "COP",
   "cut": 0.2,
   "group": "house",
   "hi": 1800000,
   "id": "i04",
   "lo": 1200000,
   "name": {
    "en": "Food for 3 – La Vaquita & D1",
    "es": "Comida para 3 – La Vaquita y D1"
   },
   "note": {
    "en": "ESTIMATE 1.2–1.8M. Replace with your real receipts.",
    "es": "ESTIMADO 1,2–1,8 M. Reemplázalo con tus recibos reales."
   },
   "order": 4,
   "tier": "ess"
  },
  {
   "amt": 320000,
   "cur": "COP",
   "cut": 0,
   "group": "house",
   "hi": null,
   "id": "i05",
   "lo": null,
   "name": {
    "en": "House cleaning",
    "es": "Aseo de la casa"
   },
   "note": {
    "en": "Plan: one visit fewer plus the 60k extra.",
    "es": "Plan: una visita menos y quitar los 60 mil extra."
   },
   "order": 5,
   "tier": "ess"
  },
  {
   "amt": 130000,
   "cur": "COP",
   "cut": 0,
   "group": "house",
   "hi": null,
   "id": "i06",
   "lo": null,
   "name": {
    "en": "Feta (pet) – insurance (SURA)",
    "es": "Feta (mascota) – seguro (SURA)"
   },
   "note": {
    "en": "Compare quotes at renewal.",
    "es": "Compara cotizaciones en la renovación."
   },
   "order": 6,
   "tier": "ess"
  },
  {
   "amt": 200000,
   "cur": "COP",
   "cut": 0,
   "group": "house",
   "hi": null,
   "id": "i07",
   "lo": null,
   "name": {
    "en": "Feta (pet) – food",
    "es": "Feta (mascota) – comida"
   },
   "note": {
    "en": "Pet food. Confirm the real amount.",
    "es": "Comida de la mascota. Confirma el monto real."
   },
   "order": 7,
   "tier": "ess"
  },
  {
   "amt": 165000,
   "cur": "COP",
   "cut": 0.5,
   "group": "house",
   "hi": null,
   "id": "i08",
   "lo": null,
   "name": {
    "en": "Feta (pet) – grooming",
    "es": "Feta (mascota) – peluquería"
   },
   "note": {
    "en": "Plan: every other time or at home. Confirm the real amount.",
    "es": "Plan: una vez sí y otra no, o en casa. Confirma el monto real."
   },
   "order": 8,
   "tier": "flex"
  },
  {
   "amt": 500000,
   "cur": "COP",
   "cut": 0,
   "group": "house",
   "hi": null,
   "id": "i09",
   "lo": null,
   "name": {
    "en": "Taxes / Fines",
    "es": "Impuestos / Multas"
   },
   "note": {
    "en": "Set to 500k/month. Separate taxes (fixed) from fines (avoidable).",
    "es": "Fijado en 500 mil/mes. Separa impuestos (fijos) de multas (evitables)."
   },
   "order": 9,
   "tier": "ess"
  },
  {
   "amt": 250000,
   "cur": "COP",
   "cut": 0.4,
   "group": "house",
   "hi": null,
   "id": "i10",
   "lo": null,
   "name": {
    "en": "Apple Store, DGO & platforms",
    "es": "Apple Store, DGO y plataformas"
   },
   "note": {
    "en": "Your minimum is about 250k. Plan: drop what is not used.",
    "es": "Tu mínimo es ~250 mil. Plan: quitar lo que no se use."
   },
   "order": 10,
   "tier": "flex"
  },
  {
   "amt": 0,
   "cur": "COP",
   "cut": null,
   "group": "house",
   "hi": null,
   "id": "i11",
   "lo": null,
   "name": {
    "en": "Car maintenance – EHM (regular)",
    "es": "Mantenimiento carro EHM (regular)"
   },
   "note": {
    "en": "Regular service every 3 months: enter cost per service ÷ 3. Brakes are a one-off in January (see Decide).",
    "es": "Servicio regular cada 3 meses: escribe costo por servicio ÷ 3. Los frenos son un gasto único en enero (ver Decidir)."
   },
   "order": 11,
   "tier": "ess"
  },
  {
   "amt": 0,
   "cur": "COP",
   "cut": null,
   "group": "house",
   "hi": null,
   "id": "i12",
   "lo": null,
   "name": {
    "en": "Car maintenance – EPQ (regular)",
    "es": "Mantenimiento carro EPQ (regular)"
   },
   "note": {
    "en": "Regular service every 3 months: enter cost per service ÷ 3. Brakes are a one-off in January (see Decide).",
    "es": "Servicio regular cada 3 meses: escribe costo por servicio ÷ 3. Los frenos son un gasto único en enero (ver Decidir)."
   },
   "order": 12,
   "tier": "ess"
  },
  {
   "amt": 3640000,
   "cur": "COP",
   "cut": null,
   "group": "isa",
   "hi": null,
   "id": "i13",
   "lo": null,
   "name": {
    "en": "Isa – monthly transfer",
    "es": "Isa – transferencia mensual"
   },
   "note": {
    "en": "3,640,000/month. Check what it already covers so nothing is counted twice.",
    "es": "3.640.000/mes. Verifica qué cubre ya para no contar nada dos veces."
   },
   "order": 13,
   "tier": "ess"
  },
  {
   "amt": 310000,
   "cur": "COP",
   "cut": 0,
   "group": "isa",
   "hi": null,
   "id": "i14",
   "lo": null,
   "name": {
    "en": "Car insurance – Isa (SURA)",
    "es": "Seguro del carro – Isa (SURA)"
   },
   "note": {
    "en": "Compare quotes at renewal.",
    "es": "Compara cotizaciones en la renovación."
   },
   "order": 14,
   "tier": "ess"
  },
  {
   "amt": 160000,
   "cur": "COP",
   "cut": null,
   "group": "panos",
   "hi": null,
   "id": "i15",
   "lo": null,
   "name": {
    "en": "Panos cell phone (Movistar)",
    "es": "Celular de Panos (Movistar)"
   },
   "note": {
    "en": "Your figure: 160k.",
    "es": "Tu cifra: 160 mil."
   },
   "order": 15,
   "tier": "ess"
  },
  {
   "amt": 350000,
   "cur": "COP",
   "cut": 0,
   "group": "panos",
   "hi": null,
   "id": "i16",
   "lo": null,
   "name": {
    "en": "Car insurance – Panos (SURA)",
    "es": "Seguro del carro – Panos (SURA)"
   },
   "note": {
    "en": "Compare quotes at renewal.",
    "es": "Compara cotizaciones en la renovación."
   },
   "order": 16,
   "tier": "ess"
  },
  {
   "amt": null,
   "cur": "COP",
   "cut": 0.14,
   "group": "panos",
   "hi": 200000,
   "id": "i17",
   "lo": 150000,
   "name": {
    "en": "Gasoline",
    "es": "Gasolina"
   },
   "note": {
    "en": "Your range: 150–200k. Plan: aim for the 150k end.",
    "es": "Tu rango: 150–200 mil. Plan: apuntar a los 150 mil."
   },
   "order": 17,
   "tier": "flex"
  },
  {
   "amt": 40,
   "cur": "USD",
   "cut": 0,
   "group": "panos",
   "hi": null,
   "id": "i18",
   "lo": null,
   "name": {
    "en": "Claude",
    "es": "Claude"
   },
   "note": {
    "en": "Keep one AI subscription.",
    "es": "Conserva una suscripción de IA."
   },
   "order": 18,
   "tier": "ess"
  },
  {
   "amt": 13,
   "cur": "USD",
   "cut": 0,
   "group": "panos",
   "hi": null,
   "id": "i20",
   "lo": null,
   "name": {
    "en": "Wix (Match Consultores)",
    "es": "Wix (Match Consultores)"
   },
   "note": {
    "en": "Keep only if the site earns or is needed.",
    "es": "Mantenlo solo si el sitio genera ingresos o es necesario."
   },
   "order": 20,
   "tier": "ess"
  },
  {
   "amt": 0,
   "cur": "USD",
   "cut": 1,
   "group": "panos",
   "hi": null,
   "id": "i21",
   "lo": null,
   "name": {
    "en": "Rambox",
    "es": "Rambox"
   },
   "note": {
    "en": "Free alternatives exist.",
    "es": "Existen alternativas gratis."
   },
   "order": 21,
   "tier": "disc"
  },
  {
   "amt": 350000,
   "cur": "COP",
   "cut": 0.6,
   "group": "life",
   "hi": null,
   "id": "i22",
   "lo": null,
   "name": {
    "en": "Going out",
    "es": "Salidas"
   },
   "note": {
    "en": "Plan: cap at about 200k/month.",
    "es": "Plan: tope de ~200 mil/mes."
   },
   "order": 22,
   "tier": "flex"
  },
  {
   "amt": 400000,
   "cur": "COP",
   "cut": 0.6,
   "group": "life",
   "hi": null,
   "id": "i23",
   "lo": null,
   "name": {
    "en": "Clothing",
    "es": "Ropa"
   },
   "note": {
    "en": "Plan: pause fully; buy only what passes the 2× rule.",
    "es": "Plan: pausar del todo; compra solo lo que pase la regla 2×."
   },
   "order": 23,
   "tier": "flex"
  },
  {
   "amt": 500000,
   "cur": "COP",
   "cut": 0.6,
   "group": "life",
   "hi": null,
   "id": "i24",
   "lo": null,
   "name": {
    "en": "Trips & Leisure",
    "es": "Viajes y ocio"
   },
   "note": {
    "en": "Set to 500k/month as a trip fund.",
    "es": "Fijado en 500 mil/mes como fondo de viajes."
   },
   "order": 24,
   "tier": "flex"
  },
  {
   "amt": 0,
   "cur": "EUR",
   "cut": null,
   "group": "eleni",
   "hi": null,
   "id": "i25",
   "lo": null,
   "name": {
    "en": "Eleni – building admin (Zografou)",
    "es": "Eleni – administración (Zografou)"
   },
   "note": {
    "en": "Fixed building fee.",
    "es": "Cuota fija del edificio."
   },
   "order": 25,
   "tier": "ess"
  },
  {
   "amt": 0,
   "cur": "EUR",
   "cut": null,
   "group": "eleni",
   "hi": null,
   "id": "i26",
   "lo": null,
   "name": {
    "en": "Eleni – mobile",
    "es": "Eleni – celular"
   },
   "note": {
    "en": "Two phone lines: keep one.",
    "es": "Dos líneas telefónicas: dejar una."
   },
   "order": 26,
   "tier": "flex"
  },
  {
   "amt": 0,
   "cur": "EUR",
   "cut": null,
   "group": "eleni",
   "hi": null,
   "id": "i27",
   "lo": null,
   "name": {
    "en": "Eleni – phone",
    "es": "Eleni – teléfono"
   },
   "note": {
    "en": "Compare with the line above.",
    "es": "Compárala con la línea anterior."
   },
   "order": 27,
   "tier": "flex"
  },
  {
   "amt": 0,
   "cur": "EUR",
   "cut": null,
   "group": "eleni",
   "hi": null,
   "id": "i28",
   "lo": null,
   "name": {
    "en": "Eleni – electricity (DEI)",
    "es": "Eleni – electricidad (DEI)"
   },
   "note": {
    "en": "Utility.",
    "es": "Servicio público."
   },
   "order": 28,
   "tier": "ess"
  },
  {
   "amt": 0,
   "cur": "EUR",
   "cut": null,
   "group": "eleni",
   "hi": null,
   "id": "i29",
   "lo": null,
   "name": {
    "en": "Eleni – food",
    "es": "Eleni – comida"
   },
   "note": {
    "en": "Protected.",
    "es": "Protegido."
   },
   "order": 29,
   "tier": "fam"
  },
  {
   "amt": 0,
   "cur": "EUR",
   "cut": null,
   "group": "eleni",
   "hi": null,
   "id": "i30",
   "lo": null,
   "name": {
    "en": "Eleni – extra medical",
    "es": "Eleni – médico extra"
   },
   "note": {
    "en": "Protected.",
    "es": "Protegido."
   },
   "order": 30,
   "tier": "fam"
  },
  {
   "amt": 0,
   "cur": "EUR",
   "cut": null,
   "group": "eleni",
   "hi": null,
   "id": "i31",
   "lo": null,
   "name": {
    "en": "Eleni – house helper",
    "es": "Eleni – ayuda en casa"
   },
   "note": {
    "en": "Removed from the budget (0). Old file: €2,000.",
    "es": "Retirada del presupuesto (0). Archivo viejo: €2.000."
   },
   "order": 31,
   "tier": "fam"
  }
 ]
};
