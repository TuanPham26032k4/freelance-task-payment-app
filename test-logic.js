const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log('--- BẮT ĐẦU GIẢ LẬP ---');

  // 1. Tìm User số 1 (Giả sử ông này đang đăng nhập)
  const user = await prisma.users.findUnique({
    where: { UserID: 1 }
  });

  if (!user) {
    console.log('❌ Không tìm thấy User số 1');
    return;
  }
  console.log(`👤 Người dùng hiện tại: ${user.FullName}`);

  // 2. Ông User này tạo một Project mới
  console.log('🔄 Đang tạo dự án...');
  const newProject = await prisma.projects.create({
    data: {
      Title: 'Dự án Website Bán Hàng',
      Description: 'Cần làm gấp trong 1 tháng',
      Budget: 5000000, // 5 triệu
      Status: 'OPEN',
      ClientID: user.UserID, // Quan trọng: Liên kết dự án với ông User này
      
      // MẸO: Prisma cho phép tạo luôn Task con ngay lúc tạo Project (Nested Write)
      Tasks: {
        create: [
          { Title: 'Thiết kế Database', Status: 'DONE', Position: 1 },
          { Title: 'Code giao diện', Status: 'DOING', Position: 2 }
        ]
      }
    },
    // Lấy luôn thông tin các Task vừa tạo ra để xem
    include: {
      Tasks: true
    }
  });

  console.log('✅ Đã tạo Dự án và Task thành công!');
  console.log('📦 Thông tin dự án:', newProject);
}

main()
  .catch(e => console.error(e))
  .finally(async () => await prisma.$disconnect());