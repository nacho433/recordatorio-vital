const { notFound } = require('@rv/shared');
const users = require('../data/users');

async function getMe(id) {
  const user = await users.findById(id);
  if (!user) throw notFound('Usuario no encontrado');
  return user;
}

async function updateMe(id, fields) {
  const user = await users.updateUser(id, fields);
  if (!user) throw notFound('Usuario no encontrado');
  return user;
}

module.exports = { getMe, updateMe };
