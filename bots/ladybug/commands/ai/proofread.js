const { makeTextTool } = require('../../utils/aitools');
module.exports = makeTextTool({ name: 'proofread', aliases: ['fixgrammar', 'grammar', 'fixtext'], icon: '🧹', title: 'Corrected', description: 'Fix spelling and grammar', usage: '.proofread <text>', system: 'Fix spelling, grammar and punctuation. Keep the original language, meaning and style. Return only the corrected text.' });
