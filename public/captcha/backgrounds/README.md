# 验证码背景素材

滑块验证码的背景图（320x160 PNG），由 `src/lib/slider-captcha.ts` 在出题时随机取一张，
把随机图形在随机位置挖成凹槽后，以 data URL 随题下发给前端。

**这些文件不是直接原图**：原始照片是 960x480 的实拍风景照，入库前统一做了

1. 缩放到 320x160（`sips -z 160 320`）；
2. 1px 均值模糊（3x3 均值）；
3. 每通道量化到 32 级（低 3 位清零）。

第 2、3 步是为了体积：实拍照片直接存 320x160 PNG 有 70~110KB，base64 后随题下发
每次取题要传 100~150KB；处理之后为 17~45KB（全目录约 456KB），观感仍是一张风景照，
而且缺口凹槽在模糊过的底图上反而更容易辨认。

**不要单独替换某一张为未处理的照片** —— 体积会立刻回到 100KB 一档。新增素材请按
同样三步处理后放进来，文件名用语义化英文短名（`<name>.png`），服务端按文件名排序
加载，不需要改代码。

## 素材来源

全部来自 [Lorem Picsum](https://picsum.photos)（图片本身来自 Unsplash，遵循
[Unsplash License](https://unsplash.com/license)：可免费商用、无需署名）。取图地址为
`https://picsum.photos/id/<id>/960/480`。

| 文件 | Picsum id | 作者 | Unsplash |
|------|-----------|------|----------|
| snow-peaks.png | 29 | Go Wild | https://unsplash.com/photos/V0yAek6BgGk |
| sea-horizon.png | 38 | Allyson Souza | https://unsplash.com/photos/JabLtzJl8bc |
| wooden-pier.png | 77 | May Pamintuan | https://unsplash.com/photos/j9nfqTi5T5o |
| sunset-pasture.png | 109 | Zwaddi | https://unsplash.com/photos/YvYBOSiBJE8 |
| snow-field.png | 255 | Jon Ottosson | https://unsplash.com/photos/Xg1e5bR_bL4 |
| lake-sunset.png | 265 | Chris Liu-Beers | https://unsplash.com/photos/SOx0JJK_P-g |
| green-hills.png | 287 | Aleksandra Boguslawska | https://unsplash.com/photos/c54ZhWDLEDo |
| snow-ridges.png | 296 | Greg Shield | https://unsplash.com/photos/Du30R57aCyM |
| cable-car.png | 328 | Nathalie Gouzée | https://unsplash.com/photos/hSeq6sn2HeE |
| coastline.png | 350 | Forrest Cavale | https://unsplash.com/photos/17x5rTAAvXM |
| hay-field.png | 380 | Michael Quinn | https://unsplash.com/photos/scwYrU5hCSM |
| hot-air-balloon.png | 401 | Austin Ban | https://unsplash.com/photos/0fjGQmYCRW8 |
| mountain-lake.png | 421 | Ruxandra Mateiu | https://unsplash.com/photos/9Gmf3HPHK8o |
| mountain-slope.png | 475 | Casey Fyfe | https://unsplash.com/photos/zJnpPhF4HyY |
| forest-village.png | 586 | Marco Bonomo | https://unsplash.com/photos/491PQ04olSg |
| cliff-vista.png | 685 | Joshua Earle | https://unsplash.com/photos/Dwheufds6kQ |
| golden-meadow.png | 695 | Jordan McQueen | https://unsplash.com/photos/1vsFPX_DLTM |
| sunset-water.png | 715 | Leah Tardivel | https://unsplash.com/photos/v8-AqxWvb6A |

素材读不到时（目录被删、部署漏传），`slider-captcha.ts` 会退回程序化的
「渐变 + 圆斑」背景，验证码本身不会失效。
