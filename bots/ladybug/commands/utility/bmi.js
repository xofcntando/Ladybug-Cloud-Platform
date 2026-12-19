/**
 * BMI Calculator - body mass index from height and weight
 * Usage: .bmi 70 175   (kg and cm)
 */
module.exports = {
  name: 'bmi',
  aliases: ['bodycheck', 'bmicalc'],
  category: 'utility',
  description: 'Calculate BMI from weight (kg) and height (cm)',
  usage: '.bmi <weight kg> <height cm>',
  async execute(sock, msg, args, extra) {
    const kg = Number(args[0]);
    const cm = Number(args[1]);
    if (!isFinite(kg) || !isFinite(cm) || kg <= 0 || cm <= 0) return extra.reply('⚖️ Usage: `.bmi <weight kg> <height cm>`\nExample: `.bmi 70 175`');
    const m = cm / 100;
    const bmi = kg / (m * m);
    const cat = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal weight' : bmi < 30 ? 'Overweight' : 'Obese';
    return extra.reply(`⚖️ *BMI*\n\nWeight: ${kg} kg\nHeight: ${cm} cm\n*BMI: ${bmi.toFixed(1)}* — ${cat}`);
  },
};
