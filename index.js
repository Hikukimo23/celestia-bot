const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder } = require('discord.js');
require('dotenv').config();

const Database = require('better-sqlite3');
const db = new Database('levels.db');

// Création de la table
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT,
    xp INTEGER DEFAULT 0,
    level INTEGER DEFAULT 1
  )
`);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ]
});

// XP nécessaire pour passer au niveau suivant
function xpPourNiveau(level) {
  return level * 100;
}

// Enregistrement des slash commands
async function registerCommands() {
  const commands = [
    new SlashCommandBuilder()
      .setName('rank')
      .setDescription('Voir ton niveau et ton XP'),

    new SlashCommandBuilder()
      .setName('leaderboard')
      .setDescription('Voir le top 10 des joueurs'),

    new SlashCommandBuilder()
      .setName('givexp')
      .setDescription('Donner de l\'XP à un joueur (admin)')
      .addUserOption(opt => opt.setName('joueur').setDescription('Le joueur').setRequired(true))
      .addIntegerOption(opt => opt.setName('quantite').setDescription('Quantité d\'XP').setRequired(true)),

    new SlashCommandBuilder()
      .setName('resetxp')
      .setDescription('Remettre l\'XP d\'un joueur à zéro (admin)')
      .addUserOption(opt => opt.setName('joueur').setDescription('Le joueur').setRequired(true)),
  ].map(cmd => cmd.toJSON());

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
  console.log('✅ Slash commands enregistrées !');
}

client.once('ready', async () => {
  console.log(`✅ Bot connecté en tant que ${client.user.tag}`);
  await registerCommands();
});

// Gain d'XP en envoyant des messages
const cooldowns = new Map();

client.on('messageCreate', (message) => {
  if (message.author.bot) return;

  const id = message.author.id;
  const now = Date.now();

  // Cooldown de 60 secondes pour éviter le spam
  if (cooldowns.has(id) && now - cooldowns.get(id) < 60000) return;
  cooldowns.set(id, now);

  let user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) {
    db.prepare('INSERT INTO users (id, username, xp, level) VALUES (?, ?, 0, 1)').run(id, message.author.username);
    user = { id, username: message.author.username, xp: 0, level: 1 };
  }

  const xpGagne = Math.floor(Math.random() * 10) + 15; // 15 à 25 XP par message
  let newXp = user.xp + xpGagne;
  let newLevel = user.level;

  // Vérifier si level up
  while (newXp >= xpPourNiveau(newLevel)) {
    newXp -= xpPourNiveau(newLevel);
    newLevel++;
    message.channel.send(`🎉 Félicitations ${message.author} ! Tu passes au **niveau ${newLevel}** !`);
  }

  db.prepare('UPDATE users SET xp = ?, level = ?, username = ? WHERE id = ?').run(newXp, newLevel, message.author.username, id);
});

// Slash commands
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  // /rank
  if (interaction.commandName === 'rank') {
    const id = interaction.user.id;
    let user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) user = { xp: 0, level: 1 };

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle(`📊 Rang de ${interaction.user.username}`)
      .addFields(
        { name: '⭐ Niveau', value: `${user.level}`, inline: true },
        { name: '✨ XP', value: `${user.xp} / ${xpPourNiveau(user.level)}`, inline: true },
      )
      .setThumbnail(interaction.user.displayAvatarURL());

    await interaction.reply({ embeds: [embed] });
  }

  // /leaderboard
  if (interaction.commandName === 'leaderboard') {
    const top = db.prepare('SELECT * FROM users ORDER BY level DESC, xp DESC LIMIT 10').all();
    const desc = top.map((u, i) => `**${i + 1}.** ${u.username} — Niveau ${u.level} (${u.xp} XP)`).join('\n');

    const embed = new EmbedBuilder()
      .setColor(0xFFD700)
      .setTitle('🏆 Leaderboard')
      .setDescription(desc || 'Aucun joueur pour l\'instant.');

    await interaction.reply({ embeds: [embed] });
  }

  // /givexp
  if (interaction.commandName === 'givexp') {
    if (!interaction.member.permissions.has('Administrator')) {
      return interaction.reply({ content: '❌ Tu dois être administrateur.', ephemeral: true });
    }

    const cible = interaction.options.getUser('joueur');
    const quantite = interaction.options.getInteger('quantite');
    let user = db.prepare('SELECT * FROM users WHERE id = ?').get(cible.id);

    if (!user) {
      db.prepare('INSERT INTO users (id, username, xp, level) VALUES (?, ?, 0, 1)').run(cible.id, cible.username);
      user = { id: cible.id, username: cible.username, xp: 0, level: 1 };
    }

    let newXp = user.xp + quantite;
    let newLevel = user.level;
    while (newXp >= xpPourNiveau(newLevel)) {
      newXp -= xpPourNiveau(newLevel);
      newLevel++;
    }

    db.prepare('UPDATE users SET xp = ?, level = ? WHERE id = ?').run(newXp, newLevel, cible.id);
    await interaction.reply(`✅ **${quantite} XP** donnés à ${cible.username} ! (Niveau ${newLevel})`);
  }

  // /resetxp
  if (interaction.commandName === 'resetxp') {
    if (!interaction.member.permissions.has('Administrator')) {
      return interaction.reply({ content: '❌ Tu dois être administrateur.', ephemeral: true });
    }

    const cible = interaction.options.getUser('joueur');
    db.prepare('UPDATE users SET xp = 0, level = 1 WHERE id = ?').run(cible.id);
    await interaction.reply(`✅ XP de **${cible.username}** remis à zéro.`);
  }
});

client.login(process.env.DISCORD_TOKEN);