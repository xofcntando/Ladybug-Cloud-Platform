const { makeTextTool } = require('../../utils/aitools');
module.exports = makeTextTool({ name: 'ideas', aliases: ['brainstorm', 'idea'], icon: '🧠', title: 'Ideas', description: 'Brainstorm ideas for anything', usage: '.ideas <topic>', prefix: 'Topic', system: 'Brainstorm 7 specific, creative, practical ideas for the topic. One line each, numbered. Same language as the topic. No preamble.' });
