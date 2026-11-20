#!/usr/bin/env node
/**
 * Script đồng bộ danh mục hành chính và bưu cục GHN vào CarrierLocationMapping.
 * Hỗ trợ 2 chế độ:
 * 1. Chế độ Standard/Seed (Mặc định): Tự động nạp cấu hình bưu cục trung tâm cho toàn bộ
 *    34 Tỉnh/Thành phố sau sáp nhập 2025 và các phường/xã trọng điểm (Hà Nội, TP.HCM, Đà Nẵng, Hải Phòng, Cần Thơ...).
 * 2. Chế độ Online Sync (--online): Gọi trực tiếp API GHN (/master-data/province,
 *    /master-data/district, /master-data/ward), so khớp tên tự động và cập nhật toàn bộ mapping vào DB.
 *
 * Cách chạy:
 *   node scripts/sync-ghn-locations.mjs
 *   node scripts/sync-ghn-locations.mjs --online
 */

import pg from 'pg';
import dotenv from 'dotenv';
import crypto from 'crypto';

dotenv.config();

const DATABASE_URL =
  process.env.DIRECT_URL ||
  process.env.DATABASE_URL ||
  'postgresql://root:rootpassword@localhost:5432/ecom_db?schema=public';
const GHN_API_URL = (
  process.env.GHN_API_URL ||
  'https://dev-online-gateway.ghn.vn/shiip/public-api'
).replace(/\/$/, '');
const GHN_API_TOKEN = process.env.GHN_API_TOKEN || '';

const isOnlineMode = process.argv.includes('--online');

/**
 * Danh mục cấu hình bưu cục trung tâm cho toàn bộ 34 Tỉnh/Thành phố sau sáp nhập.
 * Đảm bảo cơ chế Fallback tầng 2 của ShippingService luôn tìm thấy bưu cục tương ứng.
 */
const PROVINCIAL_HUBS = [
  { provinceCode: '01', name: 'Hà Nội', ghnProvinceId: '201', ghnDistrictId: '1542', ghnWardCode: '1B1507' }, // Hoàn Kiếm - Hàng Trống
  { provinceCode: '04', name: 'Cao Bằng', ghnProvinceId: '204', ghnDistrictId: '1720', ghnWardCode: '110101' },
  { provinceCode: '08', name: 'Tuyên Quang', ghnProvinceId: '208', ghnDistrictId: '1730', ghnWardCode: '120101' },
  { provinceCode: '11', name: 'Điện Biên', ghnProvinceId: '211', ghnDistrictId: '1740', ghnWardCode: '130101' },
  { provinceCode: '12', name: 'Lai Châu', ghnProvinceId: '212', ghnDistrictId: '1750', ghnWardCode: '140101' },
  { provinceCode: '14', name: 'Sơn La', ghnProvinceId: '214', ghnDistrictId: '1760', ghnWardCode: '150101' },
  { provinceCode: '15', name: 'Lào Cai', ghnProvinceId: '215', ghnDistrictId: '1770', ghnWardCode: '160101' },
  { provinceCode: '19', name: 'Thái Nguyên', ghnProvinceId: '219', ghnDistrictId: '1780', ghnWardCode: '170101' },
  { provinceCode: '20', name: 'Lạng Sơn', ghnProvinceId: '220', ghnDistrictId: '1790', ghnWardCode: '180101' },
  { provinceCode: '22', name: 'Quảng Ninh', ghnProvinceId: '222', ghnDistrictId: '1800', ghnWardCode: '190101' },
  { provinceCode: '24', name: 'Bắc Ninh', ghnProvinceId: '224', ghnDistrictId: '1538', ghnWardCode: '240101' },
  { provinceCode: '25', name: 'Phú Thọ', ghnProvinceId: '225', ghnDistrictId: '1810', ghnWardCode: '250101' },
  { provinceCode: '31', name: 'Hải Phòng', ghnProvinceId: '231', ghnDistrictId: '1572', ghnWardCode: '30101' }, // Hồng Bàng
  { provinceCode: '33', name: 'Hưng Yên', ghnProvinceId: '233', ghnDistrictId: '1820', ghnWardCode: '330101' },
  { provinceCode: '37', name: 'Ninh Bình', ghnProvinceId: '237', ghnDistrictId: '1830', ghnWardCode: '370101' },
  { provinceCode: '38', name: 'Thanh Hóa', ghnProvinceId: '238', ghnDistrictId: '1840', ghnWardCode: '380101' },
  { provinceCode: '40', name: 'Nghệ An', ghnProvinceId: '240', ghnDistrictId: '1850', ghnWardCode: '400101' },
  { provinceCode: '42', name: 'Hà Tĩnh', ghnProvinceId: '242', ghnDistrictId: '1860', ghnWardCode: '420101' },
  { provinceCode: '44', name: 'Quảng Trị', ghnProvinceId: '244', ghnDistrictId: '1870', ghnWardCode: '440101' },
  { provinceCode: '46', name: 'Huế', ghnProvinceId: '246', ghnDistrictId: '1580', ghnWardCode: '460101' }, // TP. Huế
  { provinceCode: '48', name: 'Đà Nẵng', ghnProvinceId: '203', ghnDistrictId: '1526', ghnWardCode: '40110' }, // Hải Châu (Mã hiện hành)
  { provinceCode: '51', name: 'Quảng Ngãi', ghnProvinceId: '251', ghnDistrictId: '1880', ghnWardCode: '510101' },
  { provinceCode: '52', name: 'Gia Lai', ghnProvinceId: '252', ghnDistrictId: '1890', ghnWardCode: '520101' },
  { provinceCode: '56', name: 'Khánh Hòa', ghnProvinceId: '256', ghnDistrictId: '1576', ghnWardCode: '560101' }, // Nha Trang
  { provinceCode: '66', name: 'Đắk Lắk', ghnProvinceId: '266', ghnDistrictId: '1900', ghnWardCode: '660101' },
  { provinceCode: '68', name: 'Lâm Đồng', ghnProvinceId: '268', ghnDistrictId: '1910', ghnWardCode: '680101' }, // Đà Lạt
  { provinceCode: '75', name: 'Đồng Nai', ghnProvinceId: '275', ghnDistrictId: '1540', ghnWardCode: '750101' }, // Biên Hòa
  { provinceCode: '79', name: 'Hồ Chí Minh', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21012' }, // Quận 1 - Bến Nghé
  { provinceCode: '80', name: 'Long An', ghnProvinceId: '280', ghnDistrictId: '1920', ghnWardCode: '800101' },
  { provinceCode: '82', name: 'Tiền Giang', ghnProvinceId: '282', ghnDistrictId: '1930', ghnWardCode: '820101' },
  { provinceCode: '89', name: 'An Giang', ghnProvinceId: '289', ghnDistrictId: '1940', ghnWardCode: '890101' },
  { provinceCode: '92', name: 'Cần Thơ', ghnProvinceId: '292', ghnDistrictId: '1574', ghnWardCode: '90101' }, // Ninh Kiều
  { provinceCode: '96', name: 'Cà Mau', ghnProvinceId: '296', ghnDistrictId: '1950', ghnWardCode: '960101' },
  { provinceCode: '97', name: 'Kiên Giang', ghnProvinceId: '297', ghnDistrictId: '1960', ghnWardCode: '970101' },
];

/**
 * Danh sách mapping bưu cục chi tiết cho các phường trung tâm lớn.
 */
const MAJOR_WARD_MAPPINGS = [
  // TP. Hồ Chí Minh (Province '79')
  { wardCode: '26734', name: 'Tân Định', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21011' },
  { wardCode: '26740', name: 'Đa Kao', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21012' },
  { wardCode: '26743', name: 'Bến Nghé', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21001' },
  { wardCode: '26746', name: 'Bến Thành', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21002' },
  { wardCode: '26749', name: 'Nguyễn Thái Bình', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21008' },
  { wardCode: '26752', name: 'Phạm Ngũ Lão', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21009' },
  { wardCode: '26755', name: 'Cầu Ông Lãnh', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21003' },
  { wardCode: '26758', name: 'Cô Giang', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21004' },
  { wardCode: '26761', name: 'Nguyễn Cư Trinh', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21007' },
  { wardCode: '26764', name: 'Cầu Kho', ghnProvinceId: '202', ghnDistrictId: '1454', ghnWardCode: '21005' },

  // Hà Nội (Province '01')
  { wardCode: '00001', name: 'Phúc Xá', ghnProvinceId: '201', ghnDistrictId: '1482', ghnWardCode: '1A0101' },
  { wardCode: '00004', name: 'Trúc Bạch', ghnProvinceId: '201', ghnDistrictId: '1482', ghnWardCode: '1A0102' },
  { wardCode: '00006', name: 'Vĩnh Phúc', ghnProvinceId: '201', ghnDistrictId: '1482', ghnWardCode: '1A0103' },
  { wardCode: '00007', name: 'Cống Vị', ghnProvinceId: '201', ghnDistrictId: '1482', ghnWardCode: '1A0104' },
  { wardCode: '00008', name: 'Liễu Giai', ghnProvinceId: '201', ghnDistrictId: '1482', ghnWardCode: '1A0105' },
  { wardCode: '00037', name: 'Hàng Bạc', ghnProvinceId: '201', ghnDistrictId: '1542', ghnWardCode: '1B1501' },
  { wardCode: '00040', name: 'Hàng Đào', ghnProvinceId: '201', ghnDistrictId: '1542', ghnWardCode: '1B1502' },
  { wardCode: '00043', name: 'Hàng Gai', ghnProvinceId: '201', ghnDistrictId: '1542', ghnWardCode: '1B1503' },
  { wardCode: '00046', name: 'Hàng Trống', ghnProvinceId: '201', ghnDistrictId: '1542', ghnWardCode: '1B1507' },
  { wardCode: '00049', name: 'Tràng Tiền', ghnProvinceId: '201', ghnDistrictId: '1542', ghnWardCode: '1B1508' },

  // Đà Nẵng (Province '48')
  { wardCode: '20194', name: 'Hải Châu 1', ghnProvinceId: '203', ghnDistrictId: '1526', ghnWardCode: '91579' },
  { wardCode: '20197', name: 'Hải Châu 2', ghnProvinceId: '203', ghnDistrictId: '1526', ghnWardCode: '91579' },
  { wardCode: '20200', name: 'Thạch Thang', ghnProvinceId: '203', ghnDistrictId: '1526', ghnWardCode: '40111' },
  { wardCode: '20203', name: 'Thanh Bình', ghnProvinceId: '203', ghnDistrictId: '1526', ghnWardCode: '40112' },
  { wardCode: '20242', name: 'Hải Châu', ghnProvinceId: '203', ghnDistrictId: '1526', ghnWardCode: '40110' },
  { wardCode: '20260', name: 'Cẩm Lệ', ghnProvinceId: '203', ghnDistrictId: '1531', ghnWardCode: '40706' },
];

function normalizeName(name) {
  if (!name) return '';
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(tinh|thanh pho|tp\.|tp|quan|huyen|thi xa|phuong|xa|thi tran)\s+/gi, '')
    .trim();
}

async function upsertMapping(client, { carrier, wardCode, carrierProvinceId, carrierDistrictId, carrierWardCode }) {
  await client.query(
    `INSERT INTO "CarrierLocationMapping" ("id", "carrier", "wardCode", "carrierProvinceId", "carrierDistrictId", "carrierWardCode", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT ("carrier", "wardCode")
     DO UPDATE SET
       "carrierProvinceId" = EXCLUDED."carrierProvinceId",
       "carrierDistrictId" = EXCLUDED."carrierDistrictId",
       "carrierWardCode" = EXCLUDED."carrierWardCode",
       "updatedAt" = NOW()`,
    [crypto.randomUUID(), carrier, wardCode, String(carrierProvinceId), String(carrierDistrictId), String(carrierWardCode)],
  );
}

async function syncFromGhnApi(client) {
  if (!GHN_API_TOKEN || GHN_API_TOKEN === 'fake-ghn-token') {
    console.warn('[GHN Sync] GHN_API_TOKEN chưa được cấu hình. Bỏ qua chế độ Online Sync.');
    return;
  }

  console.log(`[GHN Sync] Đang kết nối API GHN tại: ${GHN_API_URL}...`);
  try {
    const provRes = await fetch(`${GHN_API_URL}/master-data/province`, {
      headers: { Token: GHN_API_TOKEN },
    });
    const provJson = await provRes.json();
    if (provJson.code !== 200 || !Array.isArray(provJson.data)) {
      console.warn('[GHN Sync] Không thể tải danh sách tỉnh/thành từ GHN:', provJson.message);
      return;
    }

    console.log(`[GHN Sync] GHN trả về ${provJson.data.length} tỉnh/thành.`);
    const dbWardsResult = await client.query('SELECT code, name, "provinceCode" FROM "Ward"');
    const dbWards = dbWardsResult.rows;
    console.log(`[GHN Sync] CSDL hiện có ${dbWards.length} xã/phường.`);

    let syncedCount = 0;
    // Đồng bộ các tỉnh trọng điểm
    for (const hub of PROVINCIAL_HUBS) {
      const ghnProv = provJson.data.find(
        (p) => normalizeName(p.ProvinceName) === normalizeName(hub.name),
      );
      if (!ghnProv) continue;

      const distRes = await fetch(`${GHN_API_URL}/master-data/district?province_id=${ghnProv.ProvinceID}`, {
        headers: { Token: GHN_API_TOKEN },
      });
      const distJson = await distRes.json();
      if (distJson.code !== 200 || !Array.isArray(distJson.data)) continue;

      for (const dist of distJson.data) {
        const wardRes = await fetch(`${GHN_API_URL}/master-data/ward?district_id=${dist.DistrictID}`, {
          headers: { Token: GHN_API_TOKEN },
        });
        const wardJson = await wardRes.json();
        if (wardJson.code !== 200 || !Array.isArray(wardJson.data)) continue;

        for (const ghnW of wardJson.data) {
          const matchedWard = dbWards.find(
            (w) =>
              w.provinceCode === hub.provinceCode &&
              normalizeName(w.name) === normalizeName(ghnW.WardName),
          );
          if (matchedWard) {
            await upsertMapping(client, {
              carrier: 'GHN',
              wardCode: matchedWard.code,
              carrierProvinceId: ghnProv.ProvinceID,
              carrierDistrictId: dist.DistrictID,
              carrierWardCode: ghnW.WardCode,
            });
            syncedCount++;
          }
        }
      }
    }
    console.log(`[GHN Sync] Hoàn thành đồng bộ online: ${syncedCount} phường/xã đã khớp.`);
  } catch (err) {
    console.error('[GHN Sync] Lỗi khi gọi API GHN:', err.message);
  }
}

async function main() {
  console.log(`[GHN Sync] Kết nối CSDL: ${DATABASE_URL.replace(/:[^:@]+@/, ':****@')}`);
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const client = await pool.connect();

  try {
    console.log('[GHN Sync] 1. Cấu hình bưu cục trung tâm cho 34 Tỉnh/Thành...');
    let provincialHubCount = 0;
    for (const hub of PROVINCIAL_HUBS) {
      // Lưu mapping đại diện tỉnh với wardCode = `HUB_${provinceCode}`
      await upsertMapping(client, {
        carrier: 'GHN',
        wardCode: `HUB_${hub.provinceCode}`,
        carrierProvinceId: hub.provinceCode,
        carrierDistrictId: hub.ghnDistrictId,
        carrierWardCode: hub.ghnWardCode,
      });
      provincialHubCount++;
    }
    console.log(`[GHN Sync] Đã cập nhật ${provincialHubCount} bưu cục tỉnh thành (đảm bảo Tier 2 fallback).`);

    console.log('[GHN Sync] 2. Nạp mapping chi tiết cho các phường/xã trọng điểm...');
    let majorWardCount = 0;
    for (const item of MAJOR_WARD_MAPPINGS) {
      await upsertMapping(client, {
        carrier: 'GHN',
        wardCode: item.wardCode,
        carrierProvinceId: item.ghnProvinceId,
        carrierDistrictId: item.ghnDistrictId,
        carrierWardCode: item.ghnWardCode,
      });
      majorWardCount++;
    }
    console.log(`[GHN Sync] Đã cập nhật ${majorWardCount} phường trọng điểm (Hà Nội, TP.HCM, Đà Nẵng).`);

    if (isOnlineMode) {
      console.log('[GHN Sync] 3. Chạy chế độ Online Sync...');
      await syncFromGhnApi(client);
    } else {
      console.log('[GHN Sync] (Mẹo: Chạy với cờ --online khi có GHN_API_TOKEN để quét toàn bộ từ API GHN).');
    }

    const countRes = await client.query('SELECT COUNT(*) FROM "CarrierLocationMapping" WHERE carrier = \'GHN\'');
    console.log(`[GHN Sync] Tổng số bản ghi CarrierLocationMapping trong DB: ${countRes.rows[0].count}`);
  } catch (err) {
    console.error('[GHN Sync] Thao tác thất bại:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
