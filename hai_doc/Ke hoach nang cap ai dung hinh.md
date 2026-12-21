# Pictus — Kế hoạch nâng cấp AI dựng mô hình voxel

**Mục tiêu:** AI dựng mô hình trong lưới 64³ đẹp, cân đối và đủ chi tiết mà chưa cần dữ liệu huấn luyện. Song song, hệ thống tự gom dữ liệu để dùng về sau.

**Thực tế của Pictus (đã đối chiếu code, 2026-11-25):**
- Stack: TypeScript + Svelte 5 + Three.js, vỏ desktop Tauri 2 (Rust).
- Lưới `VoxelGrid` (`src/lib/core/grid.ts`): `Uint8Array`, mỗi cạnh 1–128, **trục Z hướng lên** (z = lớp in), x và y nằm ngang, gốc (0,0,0) ở một góc. Bộ test dùng lưới 64³.
- Màu là **chỉ số bảng màu** 1–255 (0 = rỗng), bảng mặc định có 16 màu.
- **Pictus không tự gọi LLM.** AI bên ngoài (Claude Code…) điều khiển Pictus qua **MCP** (`src/lib/mcp/`). Các công cụ hiện có: `get_model`, `get_layer`, `set_voxels`, `fill_box`, `fix_thin_contacts`, `new_model`, `set_color`, `undo`, `print_check`, `snapshot`.
- "Structured output" tương đương với `inputSchema` của tool MCP. Pictus kiểm tra lại mọi tham số; lời gọi sai thì không đổi gì và trả lỗi có địa chỉ để AI tự sửa.
- Mỗi lời gọi tool sửa mô hình là **một bước undo**.

**Tổng thời gian ước tính:** 4–6 tuần cho 1 người, làm tuần tự từ giai đoạn 0 đến 5. Giai đoạn 6 chạy liên tục từ tuần 2.

| # | Giai đoạn | Thời gian | Kết quả chính |
|---|---|---|---|
| 0 | Đo hiện trạng | 1–2 ngày | ✅ Xong 2026-11-25: baseline 3.77/5 (`eval/baseline/scores.md`) |
| 1 | Ngôn ngữ dựng hình (DSL) | 4–6 ngày | ✅ Xong 2026-11-25: tool MCP `build` + 3 mẫu (`eval/dsl-samples/`) |
| 2 | Vật liệu và skill thẩm mỹ | 2–3 ngày | System prompt v1 |
| 3 | Pipeline nhiều bước | 3–5 ngày | Kế hoạch → khối chính → chi tiết |
| 4 | Thư viện module và ví dụ mẫu | 3–5 ngày | 15 module, 10 ví dụ mẫu, bộ tìm ví dụ |
| 5 | Vòng tự sửa bằng hình ảnh | 4–6 ngày | Render 4 góc, model đọc ảnh rồi sửa |
| 6 | Thu thập dữ liệu | liên tục | Log, đánh giá, thư viện tự lớn dần |

**Nguyên tắc xuyên suốt:** sau mỗi giai đoạn, chạy lại bộ test ở giai đoạn 0 và so điểm. Thay đổi nào không làm tăng điểm thì không giữ.

---

## Giai đoạn 0 — Đo hiện trạng (1–2 ngày)

Không đo thì không biết nâng cấp có tác dụng hay không.

**Việc cần làm**
1. Soạn **20 prompt cố định**, chia 3 mức (nguyên văn ở mục 0.1 bên dưới):
   - Dễ (7): cái ghế, cây thông, nhà một tầng, giếng nước, đèn đường, hàng rào, cái bàn.
   - Vừa (7): nhà hai tầng có ban công, tháp canh, cây cầu, chiếc thuyền, cối xay gió, cổng làng, đền nhỏ.
   - Khó (6): lâu đài, nhà phố Hội An, phi thuyền, khu chợ, con rồng, công viên có hồ.
2. Chạy hệ thống hiện tại với từng prompt. Mỗi kết quả chụp ảnh ở 4 góc nghiêng 45° và 1 góc nhìn từ trên xuống.
3. Chấm theo **rubric thang 1–5** cho 5 tiêu chí:
   - Đúng yêu cầu: có nhận ra được vật thể không.
   - Tỷ lệ: cửa, tầng, mái có hợp lý không.
   - Chi tiết và chiều sâu: tường có phẳng lì không.
   - Màu sắc: phối vật liệu có hài hòa không.
   - Lỗi kỹ thuật: khối lơ lửng, cắt biên, rỗng vô lý.
4. Ghi thêm số token, thời gian chạy và chi phí cho mỗi lần.

**0.1. Bộ 20 prompt cố định**

Luật dùng bộ prompt:
- Gửi **nguyên văn** cột "Prompt", không thêm bớt chữ nào. Mã (D01, V01, K01…) giữ cố định để so điểm giữa các phiên bản.
- Không sửa prompt sau khi đã chạy baseline. Muốn đổi thì tạo bộ mới (v2) và chạy lại baseline từ đầu.
- Cột "Dấu hiệu phải có" chỉ dùng khi chấm tiêu chí "Đúng yêu cầu", **không** gửi cho AI.

*Mức Dễ (7) — một vật thể, ít bộ phận*

| Mã | Prompt | Dấu hiệu phải có |
|---|---|---|
| D01 | Dựng một cái ghế gỗ có bốn chân, mặt ngồi vuông và tựa lưng cao. | 4 chân, mặt ngồi, tựa lưng |
| D02 | Dựng một cây thông có thân gỗ nâu, tán lá xanh đậm xếp thành nhiều tầng nhỏ dần lên ngọn. | Thân cây, tán hình nón, nhiều tầng |
| D03 | Dựng một ngôi nhà một tầng có cửa chính, hai cửa sổ và mái dốc. | Tường, 1 cửa chính, ≥ 2 cửa sổ, mái dốc |
| D04 | Dựng một cái giếng nước bằng đá, thành giếng tròn, có mái che nhỏ và một cái gàu treo. | Thành giếng tròn, nước bên trong, cột + mái che, gàu |
| D05 | Dựng một cây đèn đường kiểu cổ điển gồm chân đế, cột cao và chụp đèn phát sáng ở đỉnh. | Chân đế, cột, chụp đèn sáng |
| D06 | Dựng một đoạn hàng rào gỗ thẳng, các cọc cách đều nhau và có hai thanh ngang nối các cọc. | Cọc cách đều, 2 thanh ngang |
| D07 | Dựng một cái bàn gỗ hình chữ nhật có bốn chân. | Mặt bàn chữ nhật, 4 chân |

*Mức Vừa (7) — nhiều bộ phận, cần đúng tỷ lệ*

| Mã | Prompt | Dấu hiệu phải có |
|---|---|---|
| V01 | Dựng một ngôi nhà hai tầng có ban công ở tầng hai phía mặt tiền, ban công có lan can, mái lợp ngói. | 2 tầng rõ, ban công nhô ra, lan can, cửa ra ban công, mái ngói |
| V02 | Dựng một tháp canh bằng gỗ đứng trên bốn chân cao, có thang leo và một chòi canh có mái trên đỉnh. | 4 chân cao, thang, chòi canh, mái |
| V03 | Dựng một cây cầu đá hình vòm bắc qua một con suối nhỏ, hai bên có lan can. | Vòm, mặt cầu, lan can 2 bên, nước bên dưới |
| V04 | Dựng một chiếc thuyền buồm bằng gỗ có thân cong, một cột buồm và cánh buồm màu trắng. | Thân thuyền cong, cột buồm, cánh buồm trắng |
| V05 | Dựng một cối xay gió có thân tháp tròn thuôn dần lên trên, mái nhọn và bốn cánh quạt lớn. | Thân tròn thuôn, mái nhọn, 4 cánh quạt |
| V06 | Dựng một cổng làng Việt Nam kiểu xưa gồm hai trụ gạch, mái ngói cong phía trên và tấm biển tên ở giữa. | 2 trụ, lối đi giữa, mái cong, biển tên |
| V07 | Dựng một ngôi đền nhỏ trên nền cao, có bậc thềm dẫn lên, hàng cột phía trước và mái ngói cong. | Nền cao, bậc thềm, hàng cột, mái cong |

*Mức Khó (6) — công trình lớn, quần thể hoặc hình hữu cơ*

| Mã | Prompt | Dấu hiệu phải có |
|---|---|---|
| K01 | Dựng một lâu đài bằng đá có tường thành bao quanh, bốn tháp tròn ở bốn góc, cổng chính có cầu kéo và một tháp chính cao ở giữa. | Tường thành, 4 tháp góc, cổng + cầu kéo, tháp chính cao nhất |
| K02 | Dựng một căn nhà phố cổ Hội An hai tầng: tường vàng, mái ngói âm dương màu nâu đỏ, cửa gỗ, ban công gỗ và đèn lồng đỏ treo trước hiên. | 2 tầng, tường vàng, mái ngói nâu đỏ, cửa gỗ, ban công gỗ, đèn lồng đỏ |
| K03 | Dựng một phi thuyền không gian thân dài, buồng lái bằng kính ở mũi, hai cánh đối xứng và động cơ phát sáng ở đuôi. | Thân dài, buồng lái kính, 2 cánh đối xứng, động cơ sáng |
| K04 | Dựng một khu chợ ngoài trời có ít nhất bốn sạp hàng mái vải nhiều màu, hàng hóa bày trên sạp và một lối đi lát đá ở giữa. | ≥ 4 sạp, mái vải nhiều màu, hàng hóa, lối đi lát đá |
| K05 | Dựng một con rồng đang đứng, thân dài, bốn chân, đuôi dài, đôi cánh dang rộng và đầu có sừng. | Thân dài, 4 chân, đuôi, 2 cánh, sừng |
| K06 | Dựng một công viên có hồ nước ở giữa, một cây cầu nhỏ bắc qua hồ, lối đi lát đá, cây xanh, ghế đá và đèn đường. | Hồ nước, cầu, lối đi, cây, ghế đá, đèn đường |

**Đầu ra:** file `eval/prompts.json`, thư mục `eval/baseline/` chứa ảnh và bảng điểm.
**Xong khi:** đã có điểm trung bình baseline cho từng tiêu chí.

**Kết quả baseline (2026-11-25):** Đúng yêu cầu 4.50 · Tỷ lệ 3.70 · **Chi tiết 2.65** · Màu sắc 3.65 · Lỗi kỹ thuật 4.35 · Tổng **3.77**.
Do công cụ `snapshot` mới có 1 góc, baseline dùng 1 ảnh overview cho mỗi prompt. Các điểm yếu chính:
- Tường phẳng.
- Hình cong thành bậc thang vuông.
- Xếp bậc chéo gây phần rời và tiếp xúc mỏng (K05, K06).
- Mô hình nhỏ so với lưới.
- Trung bình 22,6 lời gọi `fill_box` mỗi mô hình (K01 cần 52).

---

## Giai đoạn 1 — Ngôn ngữ dựng hình (DSL) (4–6 ngày)

Đây là thay đổi quan trọng nhất. AI không còn liệt kê tọa độ từng khối mà gọi các lệnh hình khối. Toàn bộ chuỗi lệnh gửi qua **một tool MCP mới tên `build`** và trở thành **một bước undo**.

**1.1. Quy ước (đưa nguyên vào mô tả tool `build`)**
- **Trục Z hướng lên.** Mặt đất là z = 0. x, y nằm ngang. Tọa độ hợp lệ từ 0 đến (cạnh lưới − 1); gọi `get_model` để biết kích thước.
- Mọi khoảng đều **bao gồm cả hai đầu**. Ví dụ `box [0,0,0]→[2,0,0]` tạo 3 khối.
- `color` là chỉ số bảng màu; **0 = xoá**, dùng để đục lỗ (cửa, cửa sổ, lòng giếng).
- Lệnh chạy theo thứ tự, lệnh sau đè lệnh trước.
- Ở giai đoạn 1 chưa có tên vật liệu. Giai đoạn 2 sẽ thêm `mat` (tên) và ánh xạ sang chỉ số bảng màu.

**1.2. Bộ lệnh v1 (9 lệnh; `place` để sang giai đoạn 4 vì chưa có thư viện module)**

| Lệnh | Tham số | Ghi chú |
|---|---|---|
| `box` | from, to, color | Khối đặc |
| `hollow_box` | from, to, color, open? | Vỏ dày 1. `open`: mảng gồm `"top"`, `"bottom"` để bỏ mặt trên/dưới |
| `line` | from, to, color | Đường 3D **nối mặt** (mỗi bước chỉ đổi 1 trục), tránh tiếp xúc mỏng khi in |
| `cylinder` | center [x,y], radius, z_from, z_to, color, hollow? | Trụ đứng. radius 0 = cột 1 ô |
| `sphere` | center [x,y,z], radius, color, half? | `half`: `"top"` hoặc `"bottom"` để lấy bán cầu |
| `roof` | from [x,y], to [x,y], z, style, color, overhang?, ridge? | style: `gable`, `hip`, `pyramid`, `flat`. Mái đặc, mỗi lớp chồng nối mặt với lớp dưới. `ridge`: `"x"` hoặc `"y"`, hướng nóc mái gable (mặc định theo cạnh dài) |
| `stairs` | from, to, dir, color | Khối bậc thang đặc trong hộp, cao dần theo `dir`: `+x`, `-x`, `+y`, `-y` |
| `repeat` | ops[], offset [dx,dy,dz], count | Lặp nhóm lệnh, mỗi lần dời thêm `offset` |
| `mirror` | axis `"x"`/`"y"`, at, ops[] | Chạy nhóm lệnh và bản đối xứng qua mặt phẳng axis = at (`at` được phép lẻ .5, đối xứng giữa hai ô) |

**1.3. Định dạng đầu vào của tool `build`**
```json
{
  "ops": [
    {"op": "box", "from": [10,10,0], "to": [30,30,0], "color": 3},
    {"op": "hollow_box", "from": [12,12,1], "to": [28,28,8], "color": 1, "open": ["top"]},
    {"op": "repeat", "offset": [4,0,0], "count": 5,
     "ops": [{"op": "box", "from": [12,12,1], "to": [12,12,8], "color": 14}]},
    {"op": "roof", "from": [11,11], "to": [29,29], "z": 9, "style": "gable", "color": 4, "overhang": 1}
  ]
}
```
`inputSchema` của tool khai báo cấu trúc này. Pictus vẫn kiểm tra lại bằng code viết tay theo mẫu `src/lib/mcp/args.ts`, **không thêm zod/ajv**.

**1.4. Trình thông dịch** (lõi thuần TS, không phụ thuộc Svelte)
- **Kiểm tra trước, sửa sau.** Một lệnh sai thì cả lời gọi bị từ chối, mô hình không đổi.
- Lỗi được gom thành danh sách có địa chỉ, ví dụ `ops[7].radius: must be a whole number from 0 to 128 (got -2)` hoặc `ops[3].ops[1].op: unknown op "cube"`. AI đọc lỗi rồi tự sửa.
- **Ngoài biên thì cắt bỏ, không lỗi.** Ô ra ngoài lưới bị bỏ, kèm cảnh báo theo lệnh (`ops[4] (sphere): 120 cells outside the grid were dropped`). Tọa độ được phép âm hoặc vượt lưới trong giới hạn ±2×128 để dễ dùng `mirror`/`repeat`.
- **Giới hạn chống quá tải:** tối đa 500 lệnh (tính cả lệnh lồng), lồng tối đa 4 cấp, tối đa 5 000 lần chạy lệnh sau khi bung `repeat`/`mirror`.
- Kết quả trả cho AI gồm: số ô thực sự đổi, số lệnh đã chạy và các cảnh báo cắt biên.
- Mỗi lệnh có unit test, gồm ca biên: radius 0, from > to, ngoài lưới, count = 1, `at` lẻ .5, lệnh lồng sai.

**1.5. File dự kiến**
- `src/lib/core/build/ops.ts`: kiểu lệnh và hàm kiểm tra đầu vào.
- `src/lib/core/build/shapes.ts`: thuật toán vẽ từng hình.
- `src/lib/core/build/run.ts`: chạy cây lệnh, xử lý `repeat`/`mirror`, cắt biên và cảnh báo.
- `src/lib/mcp/editTools.ts`: thêm tool `build`, dùng chung cơ chế một bước undo.
- `tests/build.test.ts`: test lõi.
- `tests/mcpEdit.test.ts`: test tool MCP.
- `eval/dsl-samples/{house,tower,tree}.json`: 3 mô hình mẫu, có test tự kiểm tra.

**Xong khi:**
- 3 mô hình mẫu (nhà, tháp, cây) mỗi cái ≤ 50 lệnh.
- `print_check` không báo phần rời hay tiếp xúc mỏng.
- Mọi test pass.
- Dựng lại được trên app thật qua MCP.

---

## Giai đoạn 2 — Vật liệu và skill thẩm mỹ (2–3 ngày)

**2.1. Bảng vật liệu có tên**
Gắn tên có nghĩa và vai trò cho từng vật liệu, để AI phối màu theo vai trò thay vì chọn ngẫu nhiên. Pictus lưu màu bằng chỉ số bảng màu, nên mỗi tên ánh xạ sang một màu hex. Khi `build` gặp `mat`, Pictus tìm màu đó trong bảng; nếu chưa có thì tự thêm. Lệnh vẫn nhận `color` (chỉ số) như giai đoạn 1.
```
base (nền, chân tường): stone_dark, cobble
main (tường):           plank_light, brick_red, plaster_white
trim (khung, viền, cột): log_dark, stone_brick
accent (điểm nhấn):     gold, lantern, flower_red
roof:                   tile_red, tile_blue, thatch
glass, water, leaves, grass, dirt, air
```

**2.2. System prompt v1** (lưu ở `prompts/builder_v1.md`, mỗi lần sửa thì tăng số phiên bản)

Pictus không gọi LLM, nên "system prompt" đến tay AI qua hai đường: mô tả của tool `build`, và một **MCP prompt / skill** mà client nạp khi được yêu cầu dựng hình.

Cấu trúc gồm 7 phần:
1. **Vai trò:** "Bạn là kiến trúc sư voxel. Bạn chỉ trả về lệnh DSL."
2. **Quy ước tọa độ:** chép nguyên mục 1.1.
3. **Danh sách lệnh:** chép bảng 1.2, mỗi lệnh có một ví dụ.
4. **Bảng vật liệu theo vai trò:** chép mục 2.1.
5. **Luật thẩm mỹ:**
   - Không tường phẳng: cứ 3–5 khối phải có cột nhô ra 1 khối, cửa sổ thụt vào 1 khối.
   - Tỷ lệ chuẩn: cửa rộng 1–2, cao 2–3; tầng cao 4–5; mái đưa ra ngoài tường 1 khối; cửa sổ cách sàn 1 khối.
   - Mỗi mô hình dùng đúng 3 tông: main, trim, accent. Nền dùng base, màu tối hơn tường.
   - Công trình thì đối xứng. Thiên nhiên thì bất đối xứng và có ngẫu nhiên nhẹ.
   - Kích thước dùng 30–70% lưới và đặt ở giữa, chừa chỗ cho cảnh quan.
   - Luôn thêm chi tiết nhỏ: bậc thềm, đèn, bồn hoa, hàng rào.
6. **Ràng buộc:** không khối lơ lửng (trừ khi yêu cầu nói rõ), không vượt biên, tối đa khoảng 150 lệnh.
7. **Một ví dụ hoàn chỉnh:** prompt kèm chuỗi lệnh tốt.

**Xong khi:** chạy bộ test và điểm "Tỷ lệ" và "Chi tiết" tăng so với baseline.

---

## Giai đoạn 3 — Pipeline nhiều bước (3–5 ngày)

Tách một lần gọi lớn thành 3 lần gọi nhỏ. Mỗi lần AI chỉ lo một việc.

> **Theo thực tế MCP:** chính AI client là agent nên tự chạy 3 bước. Pictus chỉ cung cấp công cụ:
> - tool `check_plan` kiểm tra kế hoạch bằng code (bbox trong lưới, không đè nhau vô lý, phần trên có phần dưới đỡ);
> - tool `build` dùng cho bước B và C;
> - prompt/skill hướng dẫn quy trình A → B → C.
>
> Việc "chọn model rẻ cho bước B, C" chỉ áp dụng khi về sau có agent riêng gọi API.

**Bước A — Kế hoạch** (trả về JSON, chưa dựng khối)
```json
{
  "concept": "Nhà gỗ 2 tầng, mái ngói đỏ, ban công phía trước",
  "palette": {"base":"stone_dark","main":"plank_light","trim":"log_dark","accent":"lantern","roof":"tile_red"},
  "parts": [
    {"name":"móng", "bbox":[[14,0,16],[40,0,38]]},
    {"name":"thân tầng 1", "bbox":[[16,1,18],[38,5,36]]},
    {"name":"thân tầng 2", "bbox":[[16,6,18],[38,10,36]]},
    {"name":"mái", "bbox":[[15,11,17],[39,17,37]]},
    {"name":"ban công", "bbox":[[20,6,14],[34,7,17]]}
  ],
  "details": ["cột góc trim","cửa chính giữa mặt nam","4 cửa sổ mỗi tầng","đèn hai bên cửa"]
}
```
Dùng code kiểm tra: các bbox nằm trong lưới, các bộ phận không đè nhau vô lý, phần trên có phần dưới đỡ.

**Bước B — Khối chính:** đưa kế hoạch vào, AI dựng từng bộ phận bằng DSL.

**Bước C — Chi tiết:** đưa kế hoạch, danh sách lệnh đã có và checklist luật thẩm mỹ vào. AI chỉ được **thêm** lệnh chi tiết, không được sửa khối chính.

**Giữa các bước:** chạy `validate` và `execute`. Có lỗi thì gửi báo cáo lỗi lại cho chính bước đó, tối đa 2 lần thử.

**Chọn model:** bước A dùng model mạnh nhất. Bước B và C có thể dùng model rẻ hơn, nhưng phải đo bằng bộ test trước khi đổi.

**Xong khi:** điểm "Đúng yêu cầu" và "Chi tiết" tăng, tỷ lệ lỗi kỹ thuật giảm. Thời gian chạy tăng không quá 2 lần.

---

## Giai đoạn 4 — Thư viện module và ví dụ mẫu (3–5 ngày)

**4.1. Module** (file `library/modules/*.json`)
Mỗi module là một chuỗi lệnh dùng tọa độ tương đối với gốc (0,0,0), quay về hướng nam, kèm kích thước bao.
Bộ đầu tiên gồm 15 module: cửa đơn, cửa đôi, cửa sổ 1×2, cửa sổ 2×2, cửa sổ vòm, cột trang trí, đèn treo, đèn đứng, cây tròn, cây thông, bụi cây, hàng rào, bậc thềm, ống khói, bồn hoa.
Lệnh `place` tự xoay module theo `facing` (N, E, S, W).

**4.2. Ví dụ mẫu** (file `library/examples/*.json`)
Bắt đầu với 10 mô hình đẹp, tự dựng hoặc chọn từ kết quả tốt nhất. Mỗi ví dụ gồm:
```json
{"title":"Nhà gỗ hai tầng","tags":["nhà","gỗ","2 tầng","ban công"],"plan":{},"ops":[],"score":4.6}
```

**4.3. Tìm ví dụ phù hợp**
- Phiên bản 1: so khớp tag và từ khóa giữa prompt và `tags`, lấy 1–2 ví dụ đưa vào bước A và B.
- Phiên bản 2, khi đã có trên 50 ví dụ: dùng embedding để tìm theo ngữ nghĩa.

**Xong khi:** bộ test có điểm trung bình ≥ baseline + 1.0 ở các tiêu chí thẩm mỹ.

---

## Giai đoạn 5 — Vòng tự sửa bằng hình ảnh (4–6 ngày)

**5.1. Kiểm tra bằng code** (rẻ, chạy trước)
- Đã có sẵn: `print_check` (phần rời, tiếp xúc mỏng) và `fix_thin_contacts`. Baseline cho thấy hai công cụ này bắt đúng lỗi của K05 và K06.
- Khối lơ lửng: flood-fill từ mặt đất, khối nào không nối được thì đánh dấu.
- Mặt tường phẳng quá dài, ví dụ một dải trên 6 khối cùng vật liệu, cùng độ sâu.
- Tỷ lệ chiếm lưới và mức độ lệch tâm.

**5.2. Render và cho model đọc ảnh**
- Mở rộng tool `snapshot` (hiện chỉ có `overview` và `current`): render 4 góc nghiêng 45° và 1 góc từ trên xuống, ghép thành 1 ảnh lưới để tiết kiệm token. Baseline cho thấy 1 góc làm khuất bộ phận bắt buộc (V03, K03).
- Gửi cho model có thị giác: ảnh, prompt gốc, rubric, kết quả kiểm tra ở 5.1 và danh sách lệnh hiện tại.
- Yêu cầu trả về:
```json
{"scores":{"match":4,"proportion":3,"detail":2,"color":4},"issues":["mặt đông phẳng","mái thiếu overhang"],
 "patch":{"remove":[12,13],"add":[{"op":"repeat","...":"..."}]}}
```
- Áp dụng patch rồi chấm lại. **Tối đa 2 vòng.** Điểm không tăng thì giữ bản tốt nhất và dừng.

**Xong khi:** tỷ lệ lỗi kỹ thuật gần bằng 0, điểm trung bình tăng thêm và chi phí mỗi lần dựng vẫn chấp nhận được.

---

## Giai đoạn 6 — Thu thập dữ liệu (liên tục từ tuần 2)

**6.1. Log mọi lần chạy:** prompt, phiên bản system prompt, kế hoạch, lệnh, ảnh, điểm tự chấm, token, thời gian.

**6.2. Tín hiệu từ người dùng**
- Nút 👍/👎. Ở 👎 cho chọn nhanh lý do: sai vật thể, xấu, thiếu chi tiết, lỗi.
- Nút "Lưu làm mẫu": đưa thẳng vào `library/examples/`.
- **Bản người dùng sửa tay** là dữ liệu quý nhất. Lưu cặp (bản AI → bản đã sửa).

**6.3. Mốc tiếp theo**
- Khoảng 100 ví dụ tốt: chuyển sang tìm ví dụ bằng embedding.
- Trên 500 cặp (yêu cầu → lệnh) chất lượng cao: cân nhắc fine-tune một model nhỏ để giảm chi phí. Trước mốc này không nên fine-tune.

---

## Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| Chi phí và độ trễ tăng vì nhiều lượt gọi | Cache kế hoạch; dùng model rẻ cho bước B, C; cho phép tắt vòng tự sửa |
| AI dùng sai lệnh hoặc bịa tham số | Ép schema bằng structured output; trả báo cáo lỗi có cấu trúc để AI sửa |
| DSL phình to, khó bảo trì | Giữ khoảng 10 lệnh; thêm lệnh mới chỉ khi bộ test chứng minh cần |
| Prompt dài, AI quên luật | Đưa checklist luật vào bước C và bước tự sửa thay vì chỉ để ở đầu |
| Đánh giá chủ quan | Giữ cố định rubric và bộ 20 prompt; so cùng một bộ qua mọi phiên bản |

## Thứ tự file cần tạo

```
eval/prompts.json                  ✅
eval/rubric.md                     ✅
eval/baseline/                     ✅
src/lib/core/build/ops.ts          (GĐ1: kiểu lệnh + kiểm tra)
src/lib/core/build/shapes.ts       (GĐ1: vẽ hình)
src/lib/core/build/run.ts          (GĐ1: chạy cây lệnh, cắt biên)
src/lib/mcp/editTools.ts           (GĐ1: thêm tool build)
tests/build.test.ts                (GĐ1)
eval/dsl-samples/*.json            (GĐ1: nhà, tháp, cây)
src/lib/core/build/materials.ts    (GĐ2)
prompts/builder_v1.md              (GĐ2)
src/lib/core/build/plan.ts         (GĐ3: check_plan)
prompts/planner_v1.md              (GĐ3)
library/modules/*.json             (GĐ4)
library/examples/*.json            (GĐ4)
src/lib/core/analysis.ts           (GĐ5: thêm kiểm tra tường phẳng, tỷ lệ chiếm lưới)
src/lib/render/                    (GĐ5: snapshot nhiều góc)
prompts/critic_v1.md               (GĐ5)
```