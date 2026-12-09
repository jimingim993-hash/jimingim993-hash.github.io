# jimingim993-hash.github.io

온도차 스튜디오(ONDOCHA STUDIO)의 **도메인 루트 페이지**입니다.

- 루트 주소: <https://jimingim993-hash.github.io/>
- 실제 홈페이지: <https://jimingim993-hash.github.io/ondochastudio-site/>

이 저장소가 필요한 이유: 네이버 서치어드바이저가 하위 경로(`/ondochastudio-site`) 등록을
오류 코드 101로 거부하고 도메인 루트만 허용하기 때문입니다. 루트는 공식 홈페이지로
바로 이동하는 안내 페이지 역할만 합니다.

## 파일

| 파일 | 역할 |
| --- | --- |
| `index.html` | 공식 홈페이지로 0초 리다이렉트 + SEO 메타 태그 + 수동 이동 링크 |
| `robots.txt` | 전체 허용, 사이트맵 위치 안내 |
| `sitemap.xml` | 루트 + 온도차 스튜디오 공개 URL 목록 |

## 검색엔진 소유확인

`index.html`의 `<head>` 위쪽에 네이버 서치어드바이저·구글 서치콘솔용 meta 태그 자리를
주석으로 비워 두었습니다. 발급받은 코드로 주석을 풀어 커밋하면 됩니다.

```html
<meta name="naver-site-verification" content="발급받은-코드" />
```

## 배포

GitHub Pages · `main` 브랜치 루트 · HTTPS 적용 상태입니다.
