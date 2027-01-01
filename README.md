# Lumina Sky Glance

[简体中文](#简体中文) · [English](#english) · [GitHub](https://github.com/Happy-380/Lumina-Sky-Glance)

## 简体中文

Lumina Sky Glance 是一款天气网页应用，把当前天气、预报和预警集中在一个面板里。你可以搜索并收藏城市，或在浏览器授权后查看当前位置的天气。

### 主要功能

- 查看实时天气、逐小时与多日预报，以及温度、降水、风和气压等指标的详情。
- 查看空气质量及部分地区的官方天气预警。
- 在右上角「⋯ → 单位」中调整温度、风速、降水、气压和距离单位；在「⋯ → 关于」中查看应用信息和源码链接。
- 界面支持简体中文和英文。城市收藏与显示偏好保存在当前浏览器中。

### 本地开发

需要 Node.js 22.12+ 和 npm。

```sh
git clone https://github.com/Happy-380/Lumina-Sky-Glance.git
cd Lumina-Sky-Glance
npm ci
npm run dev
```

在浏览器打开终端显示的本地地址（通常为 `http://localhost:5173`）。实时天气和城市搜索需要联网。运行 `npm run build` 生成生产构建，或运行 `npm run lint` 检查代码。

### 技术与数据来源

应用使用 TanStack Start、React、TypeScript、Vite 和 Tailwind CSS。天气和空气质量数据主要来自 [Open-Meteo](https://open-meteo.com/) 与 [OpenWeather](https://openweathermap.org/)；部分地区的预警来自[中国中央气象台](https://www.nmc.cn/)和[美国国家气象局](https://www.weather.gov/)。数据及预警覆盖因地区而异。

## English

Lumina Sky Glance is a web weather dashboard for current conditions, forecasts, and alerts. Search for and save cities, or allow browser location access to see the weather where you are.

### Features

- See current conditions, hourly and multi-day forecasts, and details such as temperature, precipitation, wind, and pressure.
- Check air quality and official weather alerts where available.
- Use **⋯ → Units** to adjust temperature, wind speed, precipitation, pressure, and distance units. Open **⋯ → About** for app information and the source link.
- The interface supports English and Simplified Chinese. Saved cities and display preferences are stored in the current browser.

### Local development

Requires Node.js 22.12+ and npm.

```sh
git clone https://github.com/Happy-380/Lumina-Sky-Glance.git
cd Lumina-Sky-Glance
npm ci
npm run dev
```

Open the local address printed in the terminal (usually `http://localhost:5173`). Live weather and city search require an internet connection. Run `npm run build` for a production build or `npm run lint` to check the code.

### Stack and data sources

Built with TanStack Start, React, TypeScript, Vite, and Tailwind CSS. Weather and air quality data come primarily from [Open-Meteo](https://open-meteo.com/) and [OpenWeather](https://openweathermap.org/). Regional alerts come from [China’s National Meteorological Center](https://www.nmc.cn/) and the [U.S. National Weather Service](https://www.weather.gov/). Data and alert coverage vary by region.
