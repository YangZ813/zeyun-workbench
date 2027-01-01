'use strict';
/**
 * 重置为演示数据（会清空当前所有订单、排程、报工、发货、员工与管理员改动）
 * 用法：node scripts/reset-data.js
 * 运行前请先停止正在运行的服务（node server.js），否则可能出现数据库被占用。
 */
const { initDatabase } = require('../db');

console.log('正在重置演示数据…');
initDatabase({ reset: true });
console.log('演示数据已重建完成。请重新执行：npm start  （或 node server.js）');