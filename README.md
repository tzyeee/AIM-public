## uni-admin

uni-admin，是基于 uni-app 和 uniCloud 的管理后台项目模版。

对于uniCloud的开发者而言，其后台管理系统应该使用本框架。

我们搭建了[uni-admin演示站点](http://hellouniadmin.dcloud.net.cn/admin/)，你登录后即可快速体验uni-admin。

uni-admin 是开源的，遵循 MIT 协议，你可以从[Github](https://github.com/dcloudio/uni-admin)或[码云](https://gitee.com/dcloud/uni-admin)获取源码，也可以从[DCloud插件市场](https://ext.dcloud.net.cn/plugin?id=3268)快捷下载。

## 框架特征
- 基于 uni-app 的宽屏适配，可自动适配 PC 宽屏和手机各端。了解[宽屏适配](https://uniapp.dcloud.io/adapt)
- 基于 uniCloud，是 serverless 的云开发。了解[uniCloud](https://uniapp.dcloud.io/uniCloud/README)
- 基于 uni-id，使用 uni-id 的用户账户、角色、权限系统。了解[uni-id](https://uniapp.dcloud.io/uniCloud/uni-id)

## 看视频，15分钟掌握uni-admin
<a target="_blank" href="https://www.bilibili.com/video/BV17p4y1a71x?p=13">
    <img src="https://vkceyugu.cdn.bspapp.com/VKCEYUGU-f184e7c3-1912-41b2-b81f-435d1b37c7b4/4332911b-6624-4587-8c77-78b68f1f8c78.jpg" alt="uni-admin视频教程" style="width: 60%;">
</a>

## 公开版本配置

本仓库为移除账号配置的公开版本。微信和 uni-app 的应用标识需自行配置。阿里云语音云函数需要配置环境变量 `ALIYUN_ACCESS_KEY_ID`、`ALIYUN_ACCESS_KEY_SECRET` 和 `ALIYUN_APP_KEY`；初始化管理员云函数需要配置 `AIM_ADMIN_USERNAME` 和 `AIM_ADMIN_PASSWORD`。请使用部署平台的安全配置管理功能，勿将真实凭据提交到仓库。

构建产物、开发者本地配置及证书文件未包含在此公开版本中。部署前请自行检查项目安全性及云服务配置。
