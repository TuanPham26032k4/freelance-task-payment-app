// ✅ Quay về cách import chuẩn
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
// ... code phía dưới giữ nguyên

async function main() {
  console.log('🔄 Đang kết nối bằng Client tùy chỉnh...');

  // Tạo thử User
  try {
    const newUser = await prisma.users.create({
      data: {
        FullName: 'User Test Manual',
        Email: 'manual@test.com',
        PasswordHash: '123456',
        Role: 'CLIENT',
        AvatarURL: 'http://test.com'
      },
    });
    console.log('✅ THÀNH CÔNG:', newUser);
  } catch (error) {
    // Nếu trùng Email thì nó sẽ báo lỗi, ta bắt lỗi để xem
    console.log('⚠️ Lỗi tạo user (có thể do trùng email):', error.message);
  }

  // Lấy danh sách
  const users = await prisma.users.findMany();
  console.log('📋 Danh sách User:', users);
}

main()
  .catch(e => console.error(e))
  .finally(async () => await prisma.$disconnect());