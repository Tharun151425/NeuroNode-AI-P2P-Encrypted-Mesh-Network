const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const devices = await prisma.device.findMany();
  console.log('Devices in DB:');
  console.log(JSON.stringify(devices, null, 2));
  
  const messages = await prisma.message.findMany({
    take: 10,
    orderBy: { timestamp: 'desc' }
  });
  console.log('\nLast 10 messages:');
  console.log(JSON.stringify(messages, null, 2));
}

main()
  .catch(e => console.error(e))
  .finally(async () => await prisma.$disconnect());
